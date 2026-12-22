#!/usr/bin/env node
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { PrismaClient } from "@prisma/client";

if (existsSync(".env.local")) {
  loadEnvFile(".env.local");
}

function parseArgs(argv) {
  const args = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token?.startsWith("--")) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      args.set(key, next);
      i += 1;
    } else {
      args.set(key, "true");
    }
  }
  return args;
}

function normalizePhone(raw) {
  if (!raw || typeof raw !== "string") return null;
  const compact = raw.trim().replace(/[\s\-()]/g, "");
  if (!compact) return null;
  if (/^1[3-9]\d{9}$/.test(compact)) return `+86${compact}`;
  if (/^861[3-9]\d{9}$/.test(compact)) return `+${compact}`;
  return compact;
}

function normalizeEmail(raw) {
  if (!raw || typeof raw !== "string") return null;
  const value = raw.trim().toLowerCase();
  return value.includes("@") ? value : null;
}

function sha256Hex(value) {
  return createHash("sha256").update(value).digest("hex");
}

function readJsonIfProvided(path) {
  if (!path) return null;
  return JSON.parse(readFileSync(path, "utf8"));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dryRun = args.get("dry-run") === "true";
  const operatorSource = readJsonIfProvided(args.get("operator-json")) ?? {
    users: [],
    tokens: [],
  };
  const supabaseUsers = readJsonIfProvided(args.get("supabase-json")) ?? [];
  const mergeMapRaw = readJsonIfProvided(args.get("merge-map")) ?? [];
  const adminPhones = new Set(
    (args.get("admin-phones") ?? "")
      .split(",")
      .map((item) => normalizePhone(item))
      .filter(Boolean),
  );
  const setupLinksOut = args.get("setup-links-out") ?? null;
  const issuer = (process.env.AUTH_ISSUER ?? "https://roll.duliday.com").replace(/\/+$/, "");

  // merge-map.json format: [{ "phone": "13800000000", "email": "alice@duliday.com" }]
  const emailToMergedPhone = new Map();
  for (const entry of mergeMapRaw) {
    const phone = normalizePhone(entry.phone);
    const email = normalizeEmail(entry.email);
    if (phone && email) {
      emailToMergedPhone.set(email, phone);
    }
  }

  const summary = {
    dryRun,
    operatorUsersInput: operatorSource.users?.length ?? 0,
    operatorTokensInput: operatorSource.tokens?.length ?? 0,
    supabaseUsersInput: Array.isArray(supabaseUsers) ? supabaseUsers.length : 0,
    createdUsers: 0,
    mergedUsers: 0,
    skippedIdentities: 0,
    migratedTokens: 0,
    generatedSetupLinks: 0,
  };

  const setupLinks = [];
  const prisma = dryRun ? null : new PrismaClient();
  const phoneToUserId = new Map();

  try {
    // Step 1: Migrate legacy roll-dashboard operator_users (preserving original UUID & argon2 password_hash)
    for (const legacyUser of operatorSource.users ?? []) {
      const normalizedPhone = normalizePhone(legacyUser.phone);
      if (!normalizedPhone) continue;

      const role = adminPhones.has(normalizedPhone) ? "admin" : "operator";
      const displayName =
        (typeof legacyUser.boss_username === "string" && legacyUser.boss_username.trim()) ||
        normalizedPhone;

      phoneToUserId.set(normalizedPhone, legacyUser.id);
      if (dryRun) {
        summary.createdUsers += 1;
        continue;
      }

      const existing = await prisma.rollUser.findUnique({ where: { id: legacyUser.id } });
      if (!existing) {
        await prisma.rollUser.create({
          data: {
            id: legacyUser.id,
            displayName,
            status: "active",
            role,
            passwordHash: legacyUser.password_hash ?? null,
            createdAt: legacyUser.created_at ? new Date(legacyUser.created_at) : undefined,
            updatedAt: legacyUser.updated_at ? new Date(legacyUser.updated_at) : undefined,
          },
        });
        summary.createdUsers += 1;
      } else if (role === "admin" && existing.role !== "admin") {
        await prisma.rollUser.update({
          where: { id: existing.id },
          data: { role: "admin" },
        });
      }

      const existingPhone = await prisma.userIdentity.findUnique({
        where: { type_identifier: { type: "phone", identifier: normalizedPhone } },
      });
      if (!existingPhone) {
        await prisma.userIdentity.create({
          data: {
            userId: legacyUser.id,
            type: "phone",
            identifier: normalizedPhone,
            isPrimary: true,
          },
        });
      } else {
        summary.skippedIdentities += 1;
      }

      if (legacyUser.boss_username && String(legacyUser.boss_username).trim()) {
        const platform = legacyUser.boss_platform || "zhipin";
        const username = String(legacyUser.boss_username).trim();
        const existingBinding = await prisma.userRecruiterBinding.findUnique({
          where: { platform_username: { platform, username } },
        });
        if (!existingBinding) {
          await prisma.userRecruiterBinding.create({
            data: {
              userId: legacyUser.id,
              platform,
              username,
              isPrimary: true,
            },
          });
        }
      }
    }

    // Step 2: Migrate operator_user_tokens (same TOKEN_ENCRYPTION_KEY, zero re-encryption loss)
    for (const token of operatorSource.tokens ?? []) {
      if (dryRun) {
        summary.migratedTokens += 1;
        continue;
      }
      const exists = await prisma.operatorUserClientToken.findUnique({
        where: {
          userId_clientTokenFingerprint: {
            userId: token.user_id,
            clientTokenFingerprint: token.client_token_fingerprint,
          },
        },
      });
      if (!exists) {
        await prisma.operatorUserClientToken.create({
          data: {
            id: token.id,
            userId: token.user_id,
            clientTokenCiphertext: token.client_token_ciphertext,
            clientTokenFingerprint: token.client_token_fingerprint,
            clientTokenLabel: token.client_token_label ?? null,
            createdAt: token.created_at ? new Date(token.created_at) : undefined,
            updatedAt: token.updated_at ? new Date(token.updated_at) : undefined,
          },
        });
        summary.migratedTokens += 1;
      }
    }

    // Step 3: Migrate legacy ai-computer-use (Supabase Auth) email users
    for (const sbUser of Array.isArray(supabaseUsers) ? supabaseUsers : []) {
      const email = normalizeEmail(sbUser.email);
      const sbId = typeof sbUser.id === "string" ? sbUser.id.trim() : "";
      if (!email || !sbId) continue;

      const mergedPhone = emailToMergedPhone.get(email);
      let targetUserId = mergedPhone ? (phoneToUserId.get(mergedPhone) ?? null) : null;

      if (dryRun) {
        if (targetUserId) summary.mergedUsers += 1;
        else {
          summary.createdUsers += 1;
          summary.generatedSetupLinks += 1;
        }
        continue;
      }

      if (!targetUserId && mergedPhone) {
        const phoneIdentity = await prisma.userIdentity.findUnique({
          where: { type_identifier: { type: "phone", identifier: mergedPhone } },
        });
        targetUserId = phoneIdentity?.userId ?? null;
      }

      const existingEmailIdentity = await prisma.userIdentity.findUnique({
        where: { type_identifier: { type: "email", identifier: email } },
      });
      if (existingEmailIdentity) {
        targetUserId = existingEmailIdentity.userId;
        summary.skippedIdentities += 1;
      }

      let isNewlyCreated = false;
      if (!targetUserId) {
        const displayName =
          (typeof sbUser.display_name === "string" && sbUser.display_name.trim()) ||
          email.split("@")[0] ||
          email;
        const created = await prisma.rollUser.create({
          data: {
            displayName,
            status: "active",
            role: "user",
            passwordHash: null,
            createdAt: sbUser.created_at ? new Date(sbUser.created_at) : undefined,
          },
        });
        targetUserId = created.id;
        isNewlyCreated = true;
        summary.createdUsers += 1;
      } else if (!existingEmailIdentity) {
        summary.mergedUsers += 1;
      }

      if (!existingEmailIdentity) {
        await prisma.userIdentity.create({
          data: {
            userId: targetUserId,
            type: "email",
            identifier: email,
            verifiedAt: sbUser.email_confirmed_at ? new Date(sbUser.email_confirmed_at) : null,
            isPrimary: isNewlyCreated,
          },
        });
      }

      const existingLegacyIdentity = await prisma.userIdentity.findUnique({
        where: { type_identifier: { type: "legacy_supabase", identifier: sbId } },
      });
      if (!existingLegacyIdentity) {
        await prisma.userIdentity.create({
          data: {
            userId: targetUserId,
            type: "legacy_supabase",
            identifier: sbId,
            verifiedAt: new Date(),
            isPrimary: false,
          },
        });
      }

      if (isNewlyCreated) {
        const rawToken = randomBytes(32).toString("base64url");
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        await prisma.passwordSetupToken.create({
          data: {
            tokenHash: sha256Hex(rawToken),
            userId: targetUserId,
            purpose: "migration_setup",
            expiresAt,
          },
        });
        summary.generatedSetupLinks += 1;
        setupLinks.push({
          userId: targetUserId,
          email,
          setupUrl: `${issuer}/setup-password?token=${encodeURIComponent(rawToken)}`,
          expiresAt: expiresAt.toISOString(),
        });
      }
    }

    if (setupLinksOut && !dryRun) {
      writeFileSync(setupLinksOut, `${JSON.stringify(setupLinks, null, 2)}\n`, {
        encoding: "utf8",
        mode: 0o600,
      });
    }

    console.log(JSON.stringify(summary, null, 2));
  } finally {
    if (prisma) {
      await prisma.$disconnect();
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
