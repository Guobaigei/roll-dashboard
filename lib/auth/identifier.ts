import { createHash, randomBytes } from "node:crypto";

export const IDENTITY_TYPES = ["phone", "email", "legacy_supabase"] as const;
export type IdentityType = (typeof IDENTITY_TYPES)[number];

export const ROLL_USER_ROLES = ["user", "operator", "admin"] as const;
export type RollUserRole = (typeof ROLL_USER_ROLES)[number];

export const ROLL_USER_STATUSES = ["active", "disabled"] as const;
export type RollUserStatus = (typeof ROLL_USER_STATUSES)[number];

export const AUTH_CLIENT_TYPES = ["web", "desktop", "cli"] as const;
export type AuthClientType = (typeof AUTH_CLIENT_TYPES)[number];

export function normalizePhone(raw: string): string | null {
  const compact = raw.trim().replace(/[\s\-()]/g, "");
  if (!compact) {
    return null;
  }

  if (/^1[3-9]\d{9}$/.test(compact)) {
    return `+86${compact}`;
  }

  if (/^861[3-9]\d{9}$/.test(compact)) {
    return `+${compact}`;
  }

  if (/^\+[1-9]\d{6,14}$/.test(compact)) {
    return compact;
  }

  return null;
}

export function normalizeEmail(raw: string): string | null {
  const normalized = raw.trim().toLowerCase();
  if (!normalized || normalized.length > 254) {
    return null;
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    return null;
  }

  return normalized;
}

export function parseLoginIdentifier(
  raw: string,
): { type: "phone" | "email"; identifier: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  if (trimmed.includes("@")) {
    const email = normalizeEmail(trimmed);
    return email ? { type: "email", identifier: email } : null;
  }

  const phone = normalizePhone(trimmed);
  return phone ? { type: "phone", identifier: phone } : null;
}

export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) {
    return null;
  }

  const local = phone.startsWith("+86") && phone.length === 14 ? phone.slice(3) : phone;
  if (local.length >= 7) {
    return `${local.slice(0, 3)}****${local.slice(-4)}`;
  }

  return `${local.slice(0, 2)}***`;
}

export function maskEmail(email: string | null | undefined): string | null {
  if (!email) {
    return null;
  }

  const atIndex = email.indexOf("@");
  if (atIndex <= 0) {
    return "***";
  }

  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex);
  if (local.length <= 2) {
    return `${local[0] ?? "*"}***${domain}`;
  }

  return `${local.slice(0, 2)}***${domain}`;
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function generateOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function normalizeInviteCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function generateInviteCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(16);
  let chars = "";
  for (let i = 0; i < 16; i += 1) {
    chars += alphabet[bytes[i] % alphabet.length];
  }
  return `ROLL-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12, 16)}`;
}
