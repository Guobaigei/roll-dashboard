import "server-only";

import { randomUUID } from "node:crypto";

import { type AuthClientType, generateOpaqueToken, sha256Hex } from "@/lib/auth/identifier";
import { ROLL_REFRESH_TOKEN_TTL_SECONDS } from "@/lib/auth/jwt";
import { prisma } from "@/lib/db/prisma";
import { AppError } from "@/lib/http/errors";
import { isUuid } from "@/lib/validation/uuid";

const WEB_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

export async function createWebAuthSession(userId: string, deviceName?: string) {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + WEB_SESSION_TTL_SECONDS * 1000);
  const session = await prisma.authSession.create({
    data: {
      userId,
      familyId: randomUUID(),
      clientType: "web",
      clientId: "roll-web",
      deviceName: deviceName ?? null,
      expiresAt,
      lastUsedAt: now,
    },
  });

  return {
    sessionId: session.id,
    expiresAt: session.expiresAt,
  };
}

export async function isAuthSessionActive(sessionId: string, userId: string): Promise<boolean> {
  if (!isUuid(sessionId) || !isUuid(userId)) {
    return false;
  }

  const now = new Date();
  const session = await prisma.authSession.findFirst({
    where: {
      id: sessionId,
      userId,
      revokedAt: null,
      expiresAt: { gt: now },
    },
    select: { id: true },
  });

  return session !== null;
}

export async function revokeAuthSessionById(sessionId: string): Promise<void> {
  if (!isUuid(sessionId)) {
    return;
  }

  await prisma.authSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function createOAuthSession(input: {
  userId: string;
  clientType: Exclude<AuthClientType, "web">;
  clientId: string;
  deviceName?: string | null;
}) {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ROLL_REFRESH_TOKEN_TTL_SECONDS * 1000);
  const refreshToken = generateOpaqueToken(32);

  const session = await prisma.authSession.create({
    data: {
      userId: input.userId,
      familyId: randomUUID(),
      clientType: input.clientType,
      clientId: input.clientId,
      deviceName: input.deviceName ?? null,
      refreshTokenHash: sha256Hex(refreshToken),
      expiresAt,
      lastUsedAt: now,
    },
  });

  return {
    sessionId: session.id,
    familyId: session.familyId,
    refreshToken,
    expiresAt: session.expiresAt,
  };
}

export type RotateRefreshSessionResult =
  | {
      ok: true;
      userId: string;
      sessionId: string;
      familyId: string;
      clientId: string;
      refreshToken: string;
      expiresAt: Date;
    }
  | {
      ok: false;
      code: "invalid_grant" | "refresh_token_reused" | "refresh_token_expired" | "account_disabled";
      message: string;
    };

/**
 * Rotates an OAuth refresh token inside a transaction with strict Reuse Detection.
 * If an already-rotated or revoked refresh token is presented again, the entire token family
 * is immediately revoked to neutralize theft.
 */
export async function rotateOAuthRefreshSession(input: {
  refreshToken: string;
  clientId: string;
}): Promise<RotateRefreshSessionResult> {
  const tokenHash = sha256Hex(input.refreshToken);
  const now = new Date();

  try {
    return await prisma.$transaction(async (tx) => {
      const current = await tx.authSession.findUnique({
        where: { refreshTokenHash: tokenHash },
        include: {
          user: {
            select: { id: true, status: true },
          },
        },
      });

      if (!current || current.clientId !== input.clientId) {
        return {
          ok: false,
          code: "invalid_grant",
          message: "刷新令牌无效",
        };
      }

      if (current.replacedBySessionId !== null || current.revokedAt !== null) {
        await tx.authSession.updateMany({
          where: { familyId: current.familyId, revokedAt: null },
          data: { revokedAt: now },
        });
        return {
          ok: false,
          code: "refresh_token_reused",
          message: "检测到已失效刷新令牌被重复使用，当前设备会话已撤销，请重新登录",
        };
      }

      if (current.expiresAt <= now) {
        await tx.authSession.updateMany({
          where: { id: current.id, revokedAt: null },
          data: { revokedAt: now },
        });
        return {
          ok: false,
          code: "refresh_token_expired",
          message: "登录会话已过期，请重新登录",
        };
      }

      if (current.user.status !== "active") {
        await tx.authSession.updateMany({
          where: { userId: current.userId, revokedAt: null },
          data: { revokedAt: now },
        });
        return {
          ok: false,
          code: "account_disabled",
          message: "账号已被禁用",
        };
      }

      const nextSessionId = randomUUID();
      const nextRefreshToken = generateOpaqueToken(32);
      const nextExpiresAt = new Date(now.getTime() + ROLL_REFRESH_TOKEN_TTL_SECONDS * 1000);

      // Atomically claim the current session so concurrent requests cannot both rotate.
      const claimed = await tx.authSession.updateMany({
        where: {
          id: current.id,
          revokedAt: null,
          replacedBySessionId: null,
        },
        data: {
          revokedAt: now,
          replacedBySessionId: nextSessionId,
          lastUsedAt: now,
        },
      });

      if (claimed.count !== 1) {
        await tx.authSession.updateMany({
          where: { familyId: current.familyId, revokedAt: null },
          data: { revokedAt: now },
        });
        return {
          ok: false,
          code: "refresh_token_reused",
          message: "刷新令牌并发重放，请重新登录",
        };
      }

      await tx.authSession.create({
        data: {
          id: nextSessionId,
          userId: current.userId,
          familyId: current.familyId,
          clientType: current.clientType,
          clientId: current.clientId,
          deviceName: current.deviceName,
          refreshTokenHash: sha256Hex(nextRefreshToken),
          expiresAt: nextExpiresAt,
          lastUsedAt: now,
        },
      });

      return {
        ok: true,
        userId: current.userId,
        sessionId: nextSessionId,
        familyId: current.familyId,
        clientId: current.clientId,
        refreshToken: nextRefreshToken,
        expiresAt: nextExpiresAt,
      };
    });
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(500, "DATABASE_ERROR", "刷新登录会话失败");
  }
}

export async function revokeOAuthSessionByRefreshToken(input: {
  refreshToken: string;
  clientId?: string;
}): Promise<boolean> {
  const tokenHash = sha256Hex(input.refreshToken);
  const session = await prisma.authSession.findUnique({
    where: { refreshTokenHash: tokenHash },
    select: { id: true, familyId: true, clientId: true },
  });

  if (!session) {
    return false;
  }

  if (input.clientId && session.clientId !== input.clientId) {
    return false;
  }

  await prisma.authSession.updateMany({
    where: { familyId: session.familyId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return true;
}

export type ActiveAuthSessionItem = {
  id: string;
  familyId: string;
  clientType: string;
  clientId: string;
  deviceName: string | null;
  lastUsedAt: string;
  expiresAt: string;
  createdAt: string;
  isCurrent: boolean;
};

export async function listUserActiveAuthSessions(
  userId: string,
  currentSessionId?: string,
): Promise<ActiveAuthSessionItem[]> {
  if (!isUuid(userId)) {
    return [];
  }

  const now = new Date();
  const rows = await prisma.authSession.findMany({
    where: {
      userId,
      revokedAt: null,
      expiresAt: { gt: now },
    },
    orderBy: [{ lastUsedAt: "desc" }],
    take: 100,
  });

  return rows.map((row) => ({
    id: row.id,
    familyId: row.familyId,
    clientType: row.clientType,
    clientId: row.clientId,
    deviceName: row.deviceName,
    lastUsedAt: row.lastUsedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    isCurrent: currentSessionId === row.id,
  }));
}

export async function revokeUserAuthSessionFamily(
  userId: string,
  sessionId: string,
): Promise<{ revokedCount: number; familyId: string }> {
  if (!isUuid(userId) || !isUuid(sessionId)) {
    throw new AppError(400, "INVALID_SESSION_ID", "无效的会话 ID");
  }

  const target = await prisma.authSession.findFirst({
    where: { id: sessionId, userId },
    select: { id: true, familyId: true },
  });

  if (!target) {
    throw new AppError(404, "SESSION_NOT_FOUND", "会话不存在或无权操作");
  }

  const result = await prisma.authSession.updateMany({
    where: {
      userId,
      familyId: target.familyId,
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });

  return {
    revokedCount: result.count,
    familyId: target.familyId,
  };
}

export async function revokeOtherUserAuthSessions(
  userId: string,
  keepSessionId: string,
): Promise<{ revokedCount: number }> {
  if (!isUuid(userId) || !isUuid(keepSessionId)) {
    throw new AppError(400, "INVALID_SESSION_ID", "无效的会话 ID");
  }

  const current = await prisma.authSession.findFirst({
    where: { id: keepSessionId, userId },
    select: { id: true, familyId: true },
  });

  const result = await prisma.authSession.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(current ? { familyId: { not: current.familyId } } : { id: { not: keepSessionId } }),
    },
    data: { revokedAt: new Date() },
  });

  return { revokedCount: result.count };
}
