import "server-only";

import type { UserReplyAuthorityGrant } from "@prisma/client";

import {
  type EffectiveReplyAuthorityGrant,
  mergeEffectiveReplyAuthorityGrants,
  type ReplyAuthorityAuthScope,
} from "@/lib/auth/reply-authority-exchange";
import { prisma } from "@/lib/db/prisma";
import { AppError } from "@/lib/http/errors";

export type ReplyAuthorityGrantDto = {
  id: string;
  userId: string;
  tenantIds: string[];
  scopes: string[];
  note: string | null;
  grantedByUserId: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

function toGrantDto(row: UserReplyAuthorityGrant): ReplyAuthorityGrantDto {
  return {
    id: row.id,
    userId: row.userId,
    tenantIds: row.tenantIds,
    scopes: row.scopes,
    note: row.note,
    grantedByUserId: row.grantedByUserId,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getEffectiveReplyAuthorityGrantForUser(
  userId: string,
): Promise<EffectiveReplyAuthorityGrant> {
  const rows = await prisma.userReplyAuthorityGrant.findMany({
    where: {
      userId,
      revokedAt: null,
    },
    orderBy: [{ createdAt: "asc" }],
  });

  return mergeEffectiveReplyAuthorityGrants(rows);
}

export async function listReplyAuthorityGrants(options?: {
  userId?: string;
  includeRevoked?: boolean;
}): Promise<ReplyAuthorityGrantDto[]> {
  const rows = await prisma.userReplyAuthorityGrant.findMany({
    where: {
      ...(options?.userId ? { userId: options.userId } : {}),
      ...(options?.includeRevoked ? {} : { revokedAt: null }),
    },
    orderBy: [{ createdAt: "desc" }],
    take: 200,
  });

  return rows.map(toGrantDto);
}

export async function createReplyAuthorityGrant(input: {
  userId: string;
  tenantIds: string[];
  scopes: ReplyAuthorityAuthScope[];
  note?: string;
  grantedByUserId?: string;
}): Promise<ReplyAuthorityGrantDto> {
  const targetUser = await prisma.rollUser.findUnique({
    where: { id: input.userId },
    select: { id: true, status: true },
  });

  if (!targetUser) {
    throw new AppError(404, "USER_NOT_FOUND", "目标用户不存在");
  }

  const created = await prisma.userReplyAuthorityGrant.create({
    data: {
      userId: input.userId,
      tenantIds: input.tenantIds,
      scopes: input.scopes,
      note: input.note ?? null,
      grantedByUserId: input.grantedByUserId ?? null,
    },
  });

  return toGrantDto(created);
}

export async function revokeReplyAuthorityGrant(id: string): Promise<ReplyAuthorityGrantDto> {
  const existing = await prisma.userReplyAuthorityGrant.findUnique({
    where: { id },
  });

  if (!existing) {
    throw new AppError(404, "GRANT_NOT_FOUND", "授权记录不存在");
  }

  if (existing.revokedAt) {
    return toGrantDto(existing);
  }

  const updated = await prisma.userReplyAuthorityGrant.update({
    where: { id },
    data: { revokedAt: new Date() },
  });

  return toGrantDto(updated);
}
