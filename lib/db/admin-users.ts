import "server-only";

import {
  generateOpaqueToken,
  maskEmail,
  maskPhone,
  type RollUserRole,
  type RollUserStatus,
  sha256Hex,
} from "@/lib/auth/identifier";
import { getAuthIssuer } from "@/lib/auth/jwt";
import { mergeEffectiveReplyAuthorityGrants } from "@/lib/auth/reply-authority-exchange";
import type {
  AdminPasswordSetupLinkResult,
  AdminUserDetail,
  AdminUserSummary,
} from "@/lib/console/admin-types";
import { prisma } from "@/lib/db/prisma";
import { AppError } from "@/lib/http/errors";
import { buildPaginationMeta, type PaginationMeta } from "@/lib/http/pagination";
import { isUuid } from "@/lib/validation/uuid";

export type AdminUserStatusFilter = RollUserStatus | "pending_setup";

export type AdminUsersPageSummary = {
  totalUsers: number;
  activeUsers: number;
  pendingSetupUsers: number;
  activeAdmins: number;
};

export type AdminUsersPageResult = {
  users: AdminUserSummary[];
  pagination: PaginationMeta;
  summary: AdminUsersPageSummary;
};

const DEFAULT_SETUP_LINK_EXPIRES_DAYS = 7;

function asRole(value: string): RollUserRole {
  return value === "admin" || value === "operator" ? value : "user";
}

function asStatus(value: string): RollUserStatus {
  return value === "disabled" ? "disabled" : "active";
}

type AdminUserQueryRow = {
  id: string;
  displayName: string;
  role: string;
  status: string;
  passwordHash: string | null;
  createdAt: Date;
  updatedAt: Date;
  identities: Array<{
    id: string;
    type: string;
    identifier: string;
    isPrimary: boolean;
    verifiedAt: Date | null;
  }>;
  recruiterBindings: Array<{
    username: string;
  }>;
  replyAuthorityGrants: Array<{
    id: string;
    tenantIds: string[];
    scopes: string[];
    note: string | null;
    revokedAt: Date | null;
    createdAt: Date;
  }>;
  authSessions: Array<{
    id: string;
    clientType: string;
    clientId: string;
    deviceName: string | null;
    lastUsedAt: Date;
    expiresAt: Date;
    createdAt: Date;
  }>;
  companionWorkspaces: Array<{
    id: string;
    workspaceId: string;
    deviceName: string;
    platform: string | null;
    status: string;
    enrolledAt: Date | null;
    lastSyncedAt: Date | null;
  }>;
  passwordSetupTokens: Array<{
    id: string;
  }>;
};

function toAdminUserSummary(
  row: AdminUserQueryRow,
  activeGrantsOverride?: ReadonlyArray<{
    tenantIds: readonly string[];
    scopes: readonly string[];
    revokedAt?: Date | null;
  }>,
): AdminUserSummary {
  const phone = row.identities.find((item) => item.type === "phone")?.identifier ?? null;
  const email = row.identities.find((item) => item.type === "email")?.identifier ?? null;
  const bossUsername = row.recruiterBindings[0]?.username ?? null;
  const activeGrants =
    activeGrantsOverride ?? row.replyAuthorityGrants.filter((grant) => grant.revokedAt === null);
  const effective = mergeEffectiveReplyAuthorityGrants(activeGrants);

  return {
    id: row.id,
    displayName: row.displayName,
    role: asRole(row.role),
    status: asStatus(row.status),
    hasPassword: Boolean(row.passwordHash),
    phone,
    maskedPhone: maskPhone(phone),
    email,
    maskedEmail: maskEmail(email),
    bossUsername,
    activeGrantCount: activeGrants.length,
    effectiveTenantCount: effective.tenantIds.length,
    activeSessionCount: row.authSessions.length,
    activeDeviceCount: row.companionWorkspaces.length,
    hasPendingSetupLink: row.passwordSetupTokens.length > 0,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function buildAdminUserWhere(filters?: {
  q?: string;
  role?: RollUserRole;
  status?: AdminUserStatusFilter;
}) {
  const query = filters?.q?.trim();
  const statusWhere =
    filters?.status === "pending_setup"
      ? { status: "active", passwordHash: null }
      : filters?.status
        ? { status: filters.status }
        : {};
  const searchWhere = query
    ? {
        OR: [
          { displayName: { contains: query, mode: "insensitive" as const } },
          {
            identities: {
              some: { identifier: { contains: query, mode: "insensitive" as const } },
            },
          },
          {
            recruiterBindings: {
              some: { username: { contains: query, mode: "insensitive" as const } },
            },
          },
          ...(isUuid(query) ? [{ id: query }] : []),
        ],
      }
    : {};

  return {
    ...(filters?.role ? { role: filters.role } : {}),
    ...statusWhere,
    ...searchWhere,
  };
}

function buildAdminUserInclude(now: Date) {
  return {
    identities: {
      orderBy: [{ isPrimary: "desc" as const }, { createdAt: "asc" as const }],
    },
    recruiterBindings: {
      orderBy: [{ isPrimary: "desc" as const }, { createdAt: "asc" as const }],
      take: 1,
    },
    replyAuthorityGrants: {
      where: { revokedAt: null },
      select: {
        id: true,
        tenantIds: true,
        scopes: true,
        note: true,
        revokedAt: true,
        createdAt: true,
      },
    },
    authSessions: {
      where: { revokedAt: null, expiresAt: { gt: now } },
      select: {
        id: true,
        clientType: true,
        clientId: true,
        deviceName: true,
        lastUsedAt: true,
        expiresAt: true,
        createdAt: true,
      },
    },
    companionWorkspaces: {
      where: { revokedAt: null },
      select: {
        id: true,
        workspaceId: true,
        deviceName: true,
        platform: true,
        status: true,
        enrolledAt: true,
        lastSyncedAt: true,
      },
    },
    passwordSetupTokens: {
      where: { consumedAt: null, expiresAt: { gt: now } },
      select: { id: true },
      take: 1,
    },
  };
}

export async function listAdminUsers(filters?: {
  q?: string;
  role?: RollUserRole;
  status?: AdminUserStatusFilter;
}): Promise<AdminUserSummary[]> {
  const now = new Date();
  const query = filters?.q?.trim();
  const rows = (await prisma.rollUser.findMany({
    where: buildAdminUserWhere(filters),
    include: buildAdminUserInclude(now),
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 500,
  })) as AdminUserQueryRow[];

  const summaries = rows.map((row) => toAdminUserSummary(row));
  const lowered = query?.toLowerCase();
  if (!lowered) {
    return summaries;
  }

  return summaries.filter((user) =>
    [user.displayName, user.phone ?? "", user.email ?? "", user.bossUsername ?? "", user.id]
      .join(" ")
      .toLowerCase()
      .includes(lowered),
  );
}

export async function listAdminUsersPage(input: {
  q?: string;
  role?: RollUserRole;
  status?: AdminUserStatusFilter;
  page: number;
  pageSize: number;
}): Promise<AdminUsersPageResult> {
  const now = new Date();
  const where = buildAdminUserWhere(input);

  const [filteredTotal, totalUsers, activeUsers, pendingSetupUsers, activeAdmins] =
    await Promise.all([
      prisma.rollUser.count({ where }),
      prisma.rollUser.count(),
      prisma.rollUser.count({ where: { status: "active" } }),
      prisma.rollUser.count({ where: { status: "active", passwordHash: null } }),
      prisma.rollUser.count({ where: { role: "admin", status: "active" } }),
    ]);

  const pagination = buildPaginationMeta(filteredTotal, input.page, input.pageSize);
  const rows =
    filteredTotal === 0
      ? []
      : ((await prisma.rollUser.findMany({
          where,
          include: buildAdminUserInclude(now),
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (pagination.page - 1) * pagination.pageSize,
          take: pagination.pageSize,
        })) as AdminUserQueryRow[]);

  return {
    users: rows.map((row) => toAdminUserSummary(row)),
    pagination,
    summary: {
      totalUsers,
      activeUsers,
      pendingSetupUsers,
      activeAdmins,
    },
  };
}

export async function getAdminUserDetail(userId: string): Promise<AdminUserDetail> {
  if (!isUuid(userId)) {
    throw new AppError(400, "INVALID_USER_ID", "无效的用户 ID");
  }

  const now = new Date();
  const [row, allActiveGrants] = await Promise.all([
    prisma.rollUser.findUnique({
      where: { id: userId },
      include: {
        identities: {
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        },
        recruiterBindings: {
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
          take: 1,
        },
        replyAuthorityGrants: {
          orderBy: [{ createdAt: "desc" }],
          take: 50,
        },
        authSessions: {
          where: { revokedAt: null, expiresAt: { gt: now } },
          orderBy: [{ lastUsedAt: "desc" }],
          take: 50,
        },
        companionWorkspaces: {
          where: { revokedAt: null },
          orderBy: [{ createdAt: "desc" }],
          take: 50,
        },
        passwordSetupTokens: {
          where: { consumedAt: null, expiresAt: { gt: now } },
          select: { id: true },
          take: 1,
        },
      },
    }) as Promise<AdminUserQueryRow | null>,
    prisma.userReplyAuthorityGrant.findMany({
      where: { userId, revokedAt: null },
      select: { tenantIds: true, scopes: true, revokedAt: true },
      orderBy: [{ createdAt: "asc" }],
    }),
  ]);

  if (!row) {
    throw new AppError(404, "USER_NOT_FOUND", "用户不存在");
  }

  const summary = toAdminUserSummary(row, allActiveGrants);
  const effectiveGrant = mergeEffectiveReplyAuthorityGrants(allActiveGrants);

  return {
    user: summary,
    identities: row.identities.map((item) => ({
      id: item.id,
      type: item.type,
      identifier: item.identifier,
      isPrimary: item.isPrimary,
      verifiedAt: item.verifiedAt ? item.verifiedAt.toISOString() : null,
    })),
    effectiveGrant,
    grants: row.replyAuthorityGrants.map((grant) => ({
      id: grant.id,
      tenantIds: grant.tenantIds,
      scopes: grant.scopes,
      note: grant.note,
      revokedAt: grant.revokedAt ? grant.revokedAt.toISOString() : null,
      createdAt: grant.createdAt.toISOString(),
    })),
    activeSessions: row.authSessions.map((session) => ({
      id: session.id,
      clientType: session.clientType,
      clientId: session.clientId,
      deviceName: session.deviceName,
      lastUsedAt: session.lastUsedAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      createdAt: session.createdAt.toISOString(),
    })),
    devices: row.companionWorkspaces.map((device) => ({
      id: device.id,
      workspaceId: device.workspaceId,
      deviceName: device.deviceName,
      platform: device.platform,
      status: device.status,
      enrolledAt: device.enrolledAt ? device.enrolledAt.toISOString() : null,
      lastSyncedAt: device.lastSyncedAt ? device.lastSyncedAt.toISOString() : null,
    })),
  };
}

export async function updateAdminUser(input: {
  actorUserId: string;
  targetUserId: string;
  role?: RollUserRole;
  status?: RollUserStatus;
}): Promise<{ user: AdminUserSummary; revokedSessionCount: number }> {
  if (!isUuid(input.targetUserId)) {
    throw new AppError(400, "INVALID_USER_ID", "无效的用户 ID");
  }

  if (input.role === undefined && input.status === undefined) {
    throw new AppError(400, "BAD_REQUEST", "请至少指定角色或状态变更");
  }

  if (input.actorUserId === input.targetUserId) {
    if (input.role !== undefined && input.role !== "admin") {
      throw new AppError(400, "SELF_MODIFICATION_FORBIDDEN", "不能降级当前登录的管理员账号");
    }
    if (input.status === "disabled") {
      throw new AppError(400, "SELF_MODIFICATION_FORBIDDEN", "不能禁用当前登录的管理员账号");
    }
  }

  const now = new Date();
  let revokedSessionCount = 0;

  await prisma.$transaction(async (tx) => {
    const existing = await tx.rollUser.findUnique({
      where: { id: input.targetUserId },
      select: { id: true, role: true, status: true },
    });

    if (!existing) {
      throw new AppError(404, "USER_NOT_FOUND", "用户不存在");
    }

    const nextRole = input.role ?? asRole(existing.role);
    const nextStatus = input.status ?? asStatus(existing.status);
    const wasActiveAdmin = existing.role === "admin" && existing.status === "active";
    const staysActiveAdmin = nextRole === "admin" && nextStatus === "active";

    if (wasActiveAdmin && !staysActiveAdmin) {
      let activeAdminCount: number;
      if (typeof tx.$queryRaw === "function") {
        // Row-lock all active admin records in deterministic ID order so concurrent
        // mutual demotion/disable requests serialize and cannot leave zero admins.
        const lockedAdmins = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM roll_users
          WHERE role = 'admin' AND status = 'active'
          ORDER BY id ASC
          FOR UPDATE
        `;
        activeAdminCount = lockedAdmins.length;
      } else {
        activeAdminCount = await tx.rollUser.count({
          where: { role: "admin", status: "active" },
        });
      }
      if (activeAdminCount <= 1) {
        throw new AppError(409, "LAST_ADMIN_REQUIRED", "系统至少需要保留一名活跃管理员");
      }
    }

    await tx.rollUser.update({
      where: { id: existing.id },
      data: {
        role: nextRole,
        status: nextStatus,
      },
    });

    if (nextStatus === "disabled") {
      const revoked = await tx.authSession.updateMany({
        where: { userId: existing.id, revokedAt: null },
        data: { revokedAt: now },
      });
      revokedSessionCount = revoked.count;
    }
  });

  const detail = await getAdminUserDetail(input.targetUserId);
  return {
    user: detail.user,
    revokedSessionCount,
  };
}

export async function createAdminPasswordSetupLink(input: {
  targetUserId: string;
  expiresInDays?: number;
}): Promise<AdminPasswordSetupLinkResult> {
  if (!isUuid(input.targetUserId)) {
    throw new AppError(400, "INVALID_USER_ID", "无效的用户 ID");
  }

  const expiresInDays = input.expiresInDays ?? DEFAULT_SETUP_LINK_EXPIRES_DAYS;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + expiresInDays * 24 * 60 * 60 * 1000);
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);

  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.rollUser.findUnique({
      where: { id: input.targetUserId },
      select: { id: true, displayName: true, status: true, passwordHash: true },
    });

    if (!existing) {
      throw new AppError(404, "USER_NOT_FOUND", "用户不存在");
    }

    if (existing.status !== "active") {
      throw new AppError(400, "ACCOUNT_DISABLED", "已禁用账号无法生成设密链接，请先恢复启用");
    }

    await tx.passwordSetupToken.updateMany({
      where: { userId: existing.id, consumedAt: null },
      data: { consumedAt: now },
    });

    const purpose = existing.passwordHash ? "admin_reset" : "migration_setup";
    await tx.passwordSetupToken.create({
      data: {
        tokenHash,
        userId: existing.id,
        purpose,
        expiresAt,
      },
    });

    return {
      userId: existing.id,
      displayName: existing.displayName,
      purpose,
    } as const;
  });

  const issuer = getAuthIssuer();
  return {
    ...result,
    setupUrl: `${issuer}/setup-password?token=${encodeURIComponent(rawToken)}`,
    expiresAt: expiresAt.toISOString(),
  };
}
