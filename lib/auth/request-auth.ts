import "server-only";

import type { NextRequest } from "next/server";

import { extractBearerToken, requireBearerUser } from "@/lib/auth/current-user";
import { getAuthIssuer } from "@/lib/auth/jwt";
import { getSessionFromCookies } from "@/lib/auth/session";
import { findRollUserById } from "@/lib/db/roll-users";
import type { RollUserAccount } from "@/lib/db/types";
import { AppError, ForbiddenError, UnauthorizedError } from "@/lib/http/errors";

export type RequestAuthContext = {
  user: RollUserAccount;
  sessionId: string;
  authMethod: "bearer" | "cookie";
};

export function assertSameOriginRequest(request: NextRequest) {
  const allowedOrigins = new Set<string>([request.nextUrl.origin]);
  try {
    allowedOrigins.add(new URL(getAuthIssuer()).origin);
  } catch {
    // Ignore malformed issuer override.
  }

  const origin = request.headers.get("origin");
  if (origin) {
    if (!allowedOrigins.has(origin)) {
      throw new ForbiddenError("跨站请求已被拒绝");
    }
    return;
  }

  const referer = request.headers.get("referer");
  if (referer) {
    try {
      if (allowedOrigins.has(new URL(referer).origin)) {
        return;
      }
    } catch {
      // Malformed referer falls through to rejection.
    }
  }

  throw new ForbiddenError("缺少同源校验头，已拒绝请求");
}

export async function authenticateRequest(
  request: NextRequest,
  options: { requireSameOriginForCookie?: boolean } = {},
): Promise<RequestAuthContext> {
  const authorizationHeader = request.headers.get("authorization");
  if (authorizationHeader !== null) {
    if (!extractBearerToken(request)) {
      throw new UnauthorizedError("访问令牌格式无效");
    }
    const { user, token } = await requireBearerUser(request);
    return { user, sessionId: token.sessionId, authMethod: "bearer" };
  }

  if (options.requireSameOriginForCookie) {
    assertSameOriginRequest(request);
  }

  const session = await getSessionFromCookies();
  if (!session) {
    throw new UnauthorizedError();
  }
  const user = await findRollUserById(session.userId);
  if (!user || user.status !== "active") {
    throw new UnauthorizedError();
  }
  return { user, sessionId: session.sessionId, authMethod: "cookie" };
}

export async function parseJsonBody(request: NextRequest): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new AppError(400, "BAD_REQUEST", "请求体必须为有效的 JSON");
  }
}

export async function parseOptionalJsonBody(request: NextRequest): Promise<unknown> {
  const text = await request.text();
  if (text.trim().length === 0) {
    return {};
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new AppError(400, "BAD_REQUEST", "请求体必须为有效的 JSON");
  }
}
