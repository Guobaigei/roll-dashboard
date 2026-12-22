import "server-only";

import type { NextRequest } from "next/server";

import { type VerifiedAccessToken, verifyRollAccessToken } from "@/lib/auth/jwt";
import { getSessionFromCookies } from "@/lib/auth/session";
import { isAuthSessionActive } from "@/lib/db/auth-sessions";
import { findRollUserById } from "@/lib/db/roll-users";
import type { RollUserAccount } from "@/lib/db/types";
import { ForbiddenError, UnauthorizedError } from "@/lib/http/errors";

export async function getCurrentUser(): Promise<RollUserAccount | null> {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return null;
    }

    const user = await findRollUserById(session.userId);
    if (!user || user.status !== "active") {
      return null;
    }

    return user;
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return null;
    }

    throw error;
  }
}

export async function requireCurrentUser(): Promise<RollUserAccount> {
  const user = await getCurrentUser();
  if (!user) {
    throw new UnauthorizedError();
  }

  return user;
}

export async function requireAdminUser(): Promise<RollUserAccount> {
  const user = await requireCurrentUser();
  if (user.role !== "admin") {
    throw new ForbiddenError("仅管理员可执行此操作");
  }

  return user;
}

export function extractBearerToken(request: NextRequest): string | null {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) {
    return null;
  }

  const token = header.slice("Bearer ".length).trim();
  return token.length > 0 ? token : null;
}

export async function requireBearerUser(request: NextRequest): Promise<{
  user: RollUserAccount;
  token: VerifiedAccessToken;
}> {
  const rawToken = extractBearerToken(request);
  if (!rawToken) {
    throw new UnauthorizedError("缺少访问令牌");
  }

  const verified = await verifyRollAccessToken(rawToken);
  const activeSession = await isAuthSessionActive(verified.sessionId, verified.userId);
  if (!activeSession) {
    throw new UnauthorizedError("登录会话已失效，请重新登录");
  }

  const user = await findRollUserById(verified.userId);
  if (!user || user.status !== "active") {
    throw new UnauthorizedError("账号不存在或已被禁用");
  }

  return { user, token: verified };
}
