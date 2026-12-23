#!/usr/bin/env node

import { createDecipheriv } from "node:crypto";
import { parseArgs } from "node:util";
import { PrismaClient } from "@prisma/client";

const VALID_SCOPES = new Set([
  "tenant-config:read",
  "tenant-config:write",
  "brand-config:read",
  "brand-sync:read",
  "brand-sync:write",
  "reply-policy:read",
  "reply-policy:write",
  "reply-policy:validate",
  "reply-policy:preview",
  "reply-policy:judge",
  "reply-feedback:write",
]);

const TENANT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizePhone(raw) {
  const cleaned = raw.trim().replace(/[\s()-]/g, "");
  if (/^1[3-9]\d{9}$/.test(cleaned)) return `+86${cleaned}`;
  if (/^861[3-9]\d{9}$/.test(cleaned)) return `+${cleaned}`;
  if (/^\+861[3-9]\d{9}$/.test(cleaned)) return cleaned;
  if (/^\+[1-9]\d{6,14}$/.test(cleaned)) return cleaned;
  return null;
}

function decryptClientToken(encrypted) {
  const rawKey = process.env.TOKEN_ENCRYPTION_KEY?.trim().replace(/^"(.*)"$/, "$1");
  if (!rawKey) {
    throw new Error("Missing TOKEN_ENCRYPTION_KEY");
  }
  const key = Buffer.from(rawKey, "base64");
  if (key.byteLength !== 32) {
    throw new Error("TOKEN_ENCRYPTION_KEY must be a 32-byte base64 key");
  }
  const [ivPart, tagPart, ciphertextPart] = encrypted.split(".");
  if (!ivPart || !tagPart || !ciphertextPart) {
    throw new Error("Invalid client token ciphertext");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivPart, "base64url"));
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextPart, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

async function resolveUser(prisma, ref) {
  const trimmed = ref.trim();
  if (UUID_PATTERN.test(trimmed)) {
    return prisma.rollUser.findUnique({ where: { id: trimmed } });
  }
  const phone = normalizePhone(trimmed);
  if (phone) {
    const identity = await prisma.userIdentity.findUnique({
      where: { type_identifier: { type: "phone", identifier: phone } },
      include: { user: true },
    });
    return identity?.user ?? null;
  }
  const email = trimmed.toLowerCase();
  const identity = await prisma.userIdentity.findUnique({
    where: { type_identifier: { type: "email", identifier: email } },
    include: { user: true },
  });
  return identity?.user ?? null;
}

function parseCsv(raw) {
  if (!raw) return [];
  return [
    ...new Set(
      raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
}

function printUsage() {
  console.error(`Usage:
  node scripts/manage-reply-grant.mjs grant --user <uuid|phone|email> --tenants <id1,id2> [--scopes <s1,s2> | --all-scopes] [--note <text>]
  node scripts/manage-reply-grant.mjs list [--user <uuid|phone|email>] [--all]
  node scripts/manage-reply-grant.mjs revoke --id <grant-uuid>
  node scripts/manage-reply-grant.mjs import-from-operator-tokens [--dry-run]`);
}

const [command, ...rest] = process.argv.slice(2);
if (!command) {
  printUsage();
  process.exit(1);
}

const prisma = new PrismaClient();

try {
  if (command === "grant") {
    const { values } = parseArgs({
      args: rest,
      options: {
        user: { type: "string" },
        tenants: { type: "string" },
        scopes: { type: "string" },
        "all-scopes": { type: "boolean", default: false },
        note: { type: "string" },
      },
    });
    if (!values.user || !values.tenants) {
      throw new Error("grant requires --user and --tenants");
    }
    const user = await resolveUser(prisma, values.user);
    if (!user) {
      throw new Error(`User not found: ${values.user}`);
    }
    const tenantIds = parseCsv(values.tenants);
    if (tenantIds.length === 0 || tenantIds.some((t) => !TENANT_ID_PATTERN.test(t))) {
      throw new Error("Invalid --tenants value");
    }
    const scopes = values["all-scopes"] ? [...VALID_SCOPES] : parseCsv(values.scopes);
    if (scopes.some((s) => !VALID_SCOPES.has(s))) {
      throw new Error("Invalid --scopes value");
    }

    const grant = await prisma.userReplyAuthorityGrant.create({
      data: {
        userId: user.id,
        tenantIds,
        scopes,
        note: values.note?.trim() || null,
      },
    });
    console.log(
      JSON.stringify(
        {
          id: grant.id,
          userId: user.id,
          displayName: user.displayName,
          tenantIds: grant.tenantIds,
          scopes: grant.scopes,
          note: grant.note,
        },
        null,
        2,
      ),
    );
  } else if (command === "list") {
    const { values } = parseArgs({
      args: rest,
      options: {
        user: { type: "string" },
        all: { type: "boolean", default: false },
      },
    });
    let userId;
    if (values.user) {
      const user = await resolveUser(prisma, values.user);
      if (!user) throw new Error(`User not found: ${values.user}`);
      userId = user.id;
    }
    const grants = await prisma.userReplyAuthorityGrant.findMany({
      where: {
        ...(userId ? { userId } : {}),
        ...(values.all ? {} : { revokedAt: null }),
      },
      include: { user: { select: { displayName: true, role: true } } },
      orderBy: [{ createdAt: "desc" }],
    });
    console.log(
      JSON.stringify(
        grants.map((g) => ({
          id: g.id,
          userId: g.userId,
          displayName: g.user.displayName,
          tenantIds: g.tenantIds,
          scopes: g.scopes,
          note: g.note,
          revokedAt: g.revokedAt ? g.revokedAt.toISOString() : null,
          createdAt: g.createdAt.toISOString(),
        })),
        null,
        2,
      ),
    );
  } else if (command === "revoke") {
    const { values } = parseArgs({
      args: rest,
      options: { id: { type: "string" } },
    });
    if (!values.id || !UUID_PATTERN.test(values.id)) {
      throw new Error("revoke requires a valid UUID --id");
    }
    const updated = await prisma.userReplyAuthorityGrant.update({
      where: { id: values.id },
      data: { revokedAt: new Date() },
    });
    console.log(JSON.stringify({ id: updated.id, revokedAt: updated.revokedAt?.toISOString() }));
  } else if (command === "import-from-operator-tokens") {
    const { values } = parseArgs({
      args: rest,
      options: { "dry-run": { type: "boolean", default: false } },
    });
    const baseUrl = (
      process.env.REPLY_AUTHORITY_BASE_URL?.trim().replace(/^"(.*)"$/, "$1") ||
      "https://reply-authority.duliday.com"
    ).replace(/\/+$/, "");

    const tokens = await prisma.operatorUserClientToken.findMany({
      include: { user: { select: { id: true, displayName: true, status: true } } },
      orderBy: [{ createdAt: "asc" }],
    });

    const perUser = new Map();
    for (const row of tokens) {
      if (row.user.status !== "active") continue;
      let plaintext;
      try {
        plaintext = decryptClientToken(row.clientTokenCiphertext);
      } catch {
        console.error(`[skip] failed to decrypt token ${row.id} for user ${row.userId}`);
        continue;
      }
      const res = await fetch(`${baseUrl}/auth/context`, {
        headers: { Authorization: `Bearer ${plaintext}`, Accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        console.error(`[skip] /auth/context returned HTTP ${res.status} for token ${row.id}`);
        continue;
      }
      const ctx = await res.json();
      if (ctx?.role !== "client" || !Array.isArray(ctx.tenantIds) || ctx.tenantIds.length === 0) {
        continue;
      }
      const entry = perUser.get(row.userId) ?? {
        displayName: row.user.displayName,
        tenantIds: new Set(),
        scopes: new Set(),
      };
      for (const tid of ctx.tenantIds) {
        if (typeof tid === "string" && TENANT_ID_PATTERN.test(tid)) entry.tenantIds.add(tid);
      }
      if (Array.isArray(ctx.scopes)) {
        for (const s of ctx.scopes) {
          if (typeof s === "string" && VALID_SCOPES.has(s)) entry.scopes.add(s);
        }
      }
      perUser.set(row.userId, entry);
    }

    const summary = [];
    for (const [userId, entry] of perUser) {
      const existing = await prisma.userReplyAuthorityGrant.findFirst({
        where: { userId, revokedAt: null },
      });
      const tenantIds = [...entry.tenantIds].sort();
      const scopes = [...entry.scopes].sort();
      if (existing) {
        summary.push({ userId, displayName: entry.displayName, action: "already_has_grant" });
        continue;
      }
      if (!values["dry-run"]) {
        await prisma.userReplyAuthorityGrant.create({
          data: {
            userId,
            tenantIds,
            scopes,
            note: "Imported from operator_user_tokens (Phase 3)",
          },
        });
      }
      summary.push({
        userId,
        displayName: entry.displayName,
        action: values["dry-run"] ? "would_create" : "created",
        tenantIds,
        scopeCount: scopes.length,
      });
    }
    console.log(JSON.stringify(summary, null, 2));
  } else {
    printUsage();
    process.exit(1);
  }
} finally {
  await prisma.$disconnect();
}
