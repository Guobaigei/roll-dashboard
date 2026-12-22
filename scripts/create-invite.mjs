#!/usr/bin/env node
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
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
  const compact = raw.trim().replace(/[\s\-()]/g, "");
  if (/^1[3-9]\d{9}$/.test(compact)) return `+86${compact}`;
  if (/^861[3-9]\d{9}$/.test(compact)) return `+${compact}`;
  if (/^\+\d{7,15}$/.test(compact)) return compact;
  throw new Error(`Invalid phone format: ${raw}`);
}

function normalizeEmail(raw) {
  const value = raw.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    throw new Error(`Invalid email format: ${raw}`);
  }
  return value;
}

function sha256Hex(value) {
  return createHash("sha256").update(value).digest("hex");
}

function generateInviteCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(16);
  let raw = "";
  for (let i = 0; i < 16; i += 1) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return `ROLL-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const prisma = new PrismaClient();

  try {
    const promoteTarget = args.get("promote-admin");
    if (promoteTarget) {
      const isEmail = promoteTarget.includes("@");
      const type = isEmail ? "email" : "phone";
      const identifier = isEmail ? normalizeEmail(promoteTarget) : normalizePhone(promoteTarget);
      const identity = await prisma.userIdentity.findUnique({
        where: { type_identifier: { type, identifier } },
        include: { user: true },
      });
      if (!identity) {
        throw new Error(`User not found for ${type}: ${identifier}`);
      }
      const updated = await prisma.rollUser.update({
        where: { id: identity.userId },
        data: { role: "admin" },
      });
      console.log(
        JSON.stringify(
          {
            action: "promote-admin",
            userId: updated.id,
            displayName: updated.displayName,
            role: updated.role,
          },
          null,
          2,
        ),
      );
      return;
    }

    const role = args.get("role") ?? "user";
    if (!["user", "operator", "admin"].includes(role)) {
      throw new Error(`Invalid --role: ${role}`);
    }
    const maxUses = Number.parseInt(args.get("max-uses") ?? "1", 10);
    if (!Number.isInteger(maxUses) || maxUses < 1) {
      throw new Error("Invalid --max-uses");
    }
    const expiresDays = Number.parseInt(args.get("expires-days") ?? "7", 10);
    if (!Number.isInteger(expiresDays) || expiresDays < 1) {
      throw new Error("Invalid --expires-days");
    }

    const boundPhone = args.get("phone") ? normalizePhone(args.get("phone")) : null;
    const boundEmail = args.get("email") ? normalizeEmail(args.get("email")) : null;
    const note = args.get("note") ?? null;

    const plainCode = generateInviteCode();
    const expiresAt = new Date(Date.now() + expiresDays * 24 * 60 * 60 * 1000);
    const created = await prisma.invitation.create({
      data: {
        codeHash: sha256Hex(plainCode),
        codePrefix: plainCode.slice(0, 9),
        role,
        boundPhone,
        boundEmail,
        note,
        maxUses,
        expiresAt,
      },
    });

    const issuer = (process.env.AUTH_ISSUER ?? "https://roll.duliday.com").replace(/\/+$/, "");
    console.log(
      JSON.stringify(
        {
          id: created.id,
          inviteCode: plainCode,
          registerUrl: `${issuer}/register?invite=${encodeURIComponent(plainCode)}`,
          role: created.role,
          boundPhone: created.boundPhone,
          boundEmail: created.boundEmail,
          maxUses: created.maxUses,
          expiresAt: created.expiresAt.toISOString(),
          note: created.note,
        },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
