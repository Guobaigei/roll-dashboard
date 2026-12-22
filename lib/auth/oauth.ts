import { createHash, timingSafeEqual } from "node:crypto";

import type { AuthClientType } from "@/lib/auth/identifier";

export type OAuthClientDescriptor = {
  clientId: string;
  clientType: Exclude<AuthClientType, "web">;
  displayName: string;
  description: string;
};

export const ALLOWED_OAUTH_CLIENTS: Record<string, OAuthClientDescriptor> = {
  "roll-cli": {
    clientId: "roll-cli",
    clientType: "cli",
    displayName: "Roll CLI",
    description: "授权本机 Roll 命令行工具读取你的账号信息并自动续期登录状态。",
  },
  "roll-desktop": {
    clientId: "roll-desktop",
    clientType: "desktop",
    displayName: "Roll Desktop",
    description: "授权本机 Roll 桌面客户端关联你的账号并管理当前设备会话。",
  },
};

export const OAUTH_CODE_TTL_SECONDS = 60;
export const DEFAULT_OAUTH_SCOPE = "openid profile offline_access";

export function getOAuthClient(clientId: string): OAuthClientDescriptor | null {
  return ALLOWED_OAUTH_CLIENTS[clientId] ?? null;
}

export function isValidLoopbackRedirectUri(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }

  if (url.protocol !== "http:") {
    return false;
  }

  if (url.username || url.password || url.hash || url.search) {
    return false;
  }

  if (url.hostname !== "127.0.0.1" && url.hostname !== "[::1]") {
    return false;
  }

  if (!url.port) {
    return false;
  }

  const port = Number.parseInt(url.port, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return false;
  }

  return url.pathname === "/auth/callback";
}

export function verifyPkceS256(codeVerifier: string, expectedChallenge: string): boolean {
  if (
    codeVerifier.length < 43 ||
    codeVerifier.length > 128 ||
    !/^[A-Za-z0-9._~-]+$/.test(codeVerifier)
  ) {
    return false;
  }

  const computed = createHash("sha256").update(codeVerifier).digest("base64url");
  const left = Buffer.from(computed, "utf8");
  const right = Buffer.from(expectedChallenge, "utf8");
  if (left.length !== right.length) {
    return false;
  }

  return timingSafeEqual(left, right);
}

/**
 * Only allow relative internal paths for post-login redirection to prevent open redirects.
 */
export function sanitizeReturnTo(raw: string | null | undefined, fallback = "/operator"): string {
  if (!raw) {
    return fallback;
  }

  const value = raw.trim();
  if (
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    /[\r\n]/.test(value)
  ) {
    return fallback;
  }

  return value;
}
