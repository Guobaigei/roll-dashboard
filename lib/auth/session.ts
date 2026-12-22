import "server-only";

import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";

import {
  createWebAuthSession,
  isAuthSessionActive,
  revokeAuthSessionById,
} from "@/lib/db/auth-sessions";
import { ConfigError, UnauthorizedError } from "@/lib/http/errors";
import { isUuid } from "@/lib/validation/uuid";

export const SESSION_COOKIE_NAME = "op_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

export type WebSessionPayload = {
  userId: string;
  sessionId: string;
};

function getSessionSecret() {
  const secret = process.env.AUTH_SESSION_SECRET;
  if (!secret) {
    throw new ConfigError("缺少 AUTH_SESSION_SECRET 配置");
  }

  return new TextEncoder().encode(secret);
}

export async function createSessionToken(payload: WebSessionPayload) {
  const now = Math.floor(Date.now() / 1000);

  return new SignJWT({ userId: payload.userId, sid: payload.sessionId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(now)
    .setExpirationTime(now + SESSION_TTL_SECONDS)
    .sign(getSessionSecret());
}

export async function readSessionToken(token: string): Promise<WebSessionPayload> {
  try {
    const { payload } = await jwtVerify(token, getSessionSecret());
    if (
      typeof payload.userId !== "string" ||
      !isUuid(payload.userId) ||
      typeof payload.sid !== "string" ||
      !isUuid(payload.sid)
    ) {
      throw new UnauthorizedError();
    }

    return { userId: payload.userId, sessionId: payload.sid };
  } catch {
    throw new UnauthorizedError();
  }
}

export async function setSessionCookie(userId: string, deviceName?: string) {
  const { sessionId } = await createWebAuthSession(userId, deviceName);
  const token = await createSessionToken({ userId, sessionId });
  const cookieStore = await cookies();

  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });

  return { sessionId };
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (rawToken) {
    try {
      const payload = await readSessionToken(rawToken);
      await revokeAuthSessionById(payload.sessionId);
    } catch {
      // Ignore expired/malformed cookie when logging out.
    }
  }

  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export async function getSessionFromCookies(): Promise<WebSessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }

  const parsed = await readSessionToken(token);
  const active = await isAuthSessionActive(parsed.sessionId, parsed.userId);
  if (!active) {
    return null;
  }

  return parsed;
}
