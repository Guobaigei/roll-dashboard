import "server-only";

import type { UserReplyAuthorityGrant } from "@prisma/client";

import { maskEmail, maskPhone, type RollUserRole } from "@/lib/auth/identifier";
import {
  type EffectiveReplyAuthorityGrant,
  mergeEffectiveReplyAuthorityGrants,
  REPLY_AUTHORITY_AUTH_SCOPES,
  type ReplyAuthorityAuthScope,
} from "@/lib/auth/reply-authority-exchange";
import type { AdminGrantListItem } from "@/lib/console/admin-types";
import { prisma } from "@/lib/db/prisma";
import { REPLY_AUTHORITY_SCOPE_LABELS } from "@/lib/format/console-labels";
import { AppError } from "@/lib/http/errors";
import { buildPaginationMeta, type PaginationMeta } from "@/lib/http/pagination";

export type AdminGrantsPageSummary = {
  activeCount: number;
};

export type AdminGrantsPageResult = {
  grants: AdminGrantListItem[];
  pagination: PaginationMeta;
  summary: AdminGrantsPageSummary;
};

function asRole(value: string): RollUserRole {
  return value === "admin" || value === "operator" ? value : "user";
}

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

const GRANT_WITH_USER_INCLUDE = {
  user: {
    select: {
      displayName: true,
      role: true,
      identities: {
        where: { type: { in: ["phone", "email"] } },
        orderBy: [{ isPrimary: "desc" as const }, { createdAt: "asc" as const }],
        select: { type: true, identifier: true },
      },
    },
  },
  grantedBy: {
    select: { displayName: true },
  },
};

function mapGrantWithUserRow(row: {
  id: string;
  userId: string;
  tenantIds: string[];
  scopes: string[];
  note: string | null;
  grantedByUserId: string | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  user: {
    displayName: string;
    role: string;
    identities: Array<{ type: string; identifier: string }>;
  };
  grantedBy: { displayName: string } | null;
}): AdminGrantListItem {
  const phone = row.user.identities.find((item) => item.type === "phone")?.identifier ?? null;
  const email = row.user.identities.find((item) => item.type === "email")?.identifier ?? null;
  const userIdentifier = maskPhone(phone) ?? maskEmail(email) ?? row.userId.slice(0, 8);

  return {
    id: row.id,
    userId: row.userId,
    userDisplayName: row.user.displayName,
    userIdentifier,
    userRole: asRole(row.user.role),
    tenantIds: row.tenantIds,
    scopes: row.scopes as ReplyAuthorityAuthScope[],
    note: row.note,
    grantedByUserId: row.grantedByUserId,
    grantedByDisplayName: row.grantedBy?.displayName ?? null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function escapeSqlLikePattern(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

function matchScopesByQuery(query: string): ReplyAuthorityAuthScope[] {
  const lowered = query.toLowerCase();
  return REPLY_AUTHORITY_AUTH_SCOPES.filter(
    (scope) =>
      scope.toLowerCase().includes(lowered) ||
      REPLY_AUTHORITY_SCOPE_LABELS[scope].toLowerCase().includes(lowered),
  );
}

async function findGrantIdsMatchingTenantSubstring(query: string): Promise<string[]> {
  if (typeof prisma.$queryRaw !== "function") {
    return [];
  }
  const likePattern = `%${escapeSqlLikePattern(query)}%`;
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id::text AS id
    FROM user_reply_authority_grants
    WHERE EXISTS (
      SELECT 1
      FROM unnest(tenant_ids) AS tenant_id
      WHERE tenant_id ILIKE ${likePattern} ESCAPE '\\'
    )
  `;
  return rows.map((row) => row.id);
}

export async function listReplyAuthorityGrantsWithUsers(options?: {
  userId?: string;
  includeRevoked?: boolean;
}): Promise<AdminGrantListItem[]> {
  const rows = await prisma.userReplyAuthorityGrant.findMany({
    where: {
      ...(options?.userId ? { userId: options.userId } : {}),
      ...(options?.includeRevoked ? {} : { revokedAt: null }),
    },
    include: GRANT_WITH_USER_INCLUDE,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 200,
  });

  return rows.map(mapGrantWithUserRow);
}

export async function listReplyAuthorityGrantsPage(input: {
  userId?: string;
  includeRevoked?: boolean;
  q?: string;
  page: number;
  pageSize: number;
}): Promise<AdminGrantsPageResult> {
  const query = input.q?.trim();
  const baseWhere = {
    ...(input.userId ? { userId: input.userId } : {}),
    ...(input.includeRevoked ? {} : { revokedAt: null }),
  };

  let searchWhere: Record<string, unknown> = {};
  if (query) {
    const [matchedTenantGrantIds] = await Promise.all([findGrantIdsMatchingTenantSubstring(query)]);
    const matchedScopes = matchScopesByQuery(query);
    searchWhere = {
      OR: [
        { note: { contains: query, mode: "insensitive" as const } },
        { user: { displayName: { contains: query, mode: "insensitive" as const } } },
        {
          user: {
            identities: {
              some: { identifier: { contains: query, mode: "insensitive" as const } },
            },
          },
        },
        { tenantIds: { has: query } },
        ...(matchedScopes.length > 0 ? [{ scopes: { hasSome: matchedScopes } }] : []),
        ...(matchedTenantGrantIds.length > 0 ? [{ id: { in: matchedTenantGrantIds } }] : []),
      ],
    };
  }

  const where = {
    ...baseWhere,
    ...searchWhere,
  };

  const [filteredTotal, activeCount] = await Promise.all([
    prisma.userReplyAuthorityGrant.count({ where }),
    prisma.userReplyAuthorityGrant.count({
      where: {
        ...(input.userId ? { userId: input.userId } : {}),
        revokedAt: null,
      },
    }),
  ]);

  const pagination = buildPaginationMeta(filteredTotal, input.page, input.pageSize);
  const rows =
    filteredTotal === 0
      ? []
      : await prisma.userReplyAuthorityGrant.findMany({
          where,
          include: GRANT_WITH_USER_INCLUDE,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (pagination.page - 1) * pagination.pageSize,
          take: pagination.pageSize,
        });

  return {
    grants: rows.map(mapGrantWithUserRow),
    pagination,
    summary: {
      activeCount,
    },
  };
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
