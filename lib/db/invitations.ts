import "server-only";

import { generateInviteCode, type RollUserRole, sha256Hex } from "@/lib/auth/identifier";
import { prisma } from "@/lib/db/prisma";
import type { InvitationSummary } from "@/lib/db/types";
import { AppError, ForbiddenError } from "@/lib/http/errors";
import { buildPaginationMeta, type PaginationMeta } from "@/lib/http/pagination";
import { isUuid } from "@/lib/validation/uuid";

export type InvitationStatusFilter = "all" | "active" | "inactive";

export type AdminInvitationsPageSummary = {
  total: number;
  active: number;
  inactive: number;
  revoked: number;
};

export type AdminInvitationsPageResult = {
  invitations: InvitationSummary[];
  pagination: PaginationMeta;
  summary: AdminInvitationsPageSummary;
};

function asRole(value: string): RollUserRole {
  return value === "admin" || value === "operator" ? value : "user";
}

function toSummary(row: {
  id: string;
  codePrefix: string;
  role: string;
  boundPhone: string | null;
  boundEmail: string | null;
  note: string | null;
  maxUses: number;
  usedCount: number;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}): InvitationSummary {
  return {
    id: row.id,
    codePrefix: row.codePrefix,
    role: asRole(row.role),
    boundPhone: row.boundPhone,
    boundEmail: row.boundEmail,
    note: row.note,
    maxUses: row.maxUses,
    usedCount: row.usedCount,
    expiresAt: row.expiresAt.toISOString(),
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function createInvitation(input: {
  createdByUserId: string;
  role: RollUserRole;
  boundPhone?: string;
  boundEmail?: string;
  note?: string;
  maxUses: number;
  expiresInDays: number;
}): Promise<{ invitation: InvitationSummary; inviteCode: string }> {
  const plainCode = generateInviteCode();
  const expiresAt = new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000);

  const created = await prisma.invitation.create({
    data: {
      codeHash: sha256Hex(plainCode),
      codePrefix: plainCode.slice(0, 9),
      role: input.role,
      boundPhone: input.boundPhone ?? null,
      boundEmail: input.boundEmail ?? null,
      note: input.note ?? null,
      maxUses: input.maxUses,
      expiresAt,
      createdByUserId: input.createdByUserId,
    },
  });

  return {
    invitation: toSummary(created),
    inviteCode: plainCode,
  };
}

export async function listInvitations(limit = 100): Promise<InvitationSummary[]> {
  const rows = await prisma.invitation.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
  });
  return rows.map(toSummary);
}

export async function listInvitationsPage(input: {
  status?: InvitationStatusFilter;
  q?: string;
  page: number;
  pageSize: number;
}): Promise<AdminInvitationsPageResult> {
  const now = new Date();
  const query = input.q?.trim();
  const activeWhere = {
    revokedAt: null,
    expiresAt: { gt: now },
    usedCount: { lt: prisma.invitation.fields.maxUses },
  };
  const inactiveWhere = {
    OR: [
      { revokedAt: { not: null } },
      { expiresAt: { lte: now } },
      { usedCount: { gte: prisma.invitation.fields.maxUses } },
    ],
  };

  const statusWhere =
    input.status === "active" ? activeWhere : input.status === "inactive" ? inactiveWhere : {};

  const searchWhere = query
    ? {
        OR: [
          { codePrefix: { contains: query, mode: "insensitive" as const } },
          { boundPhone: { contains: query, mode: "insensitive" as const } },
          { boundEmail: { contains: query, mode: "insensitive" as const } },
          { note: { contains: query, mode: "insensitive" as const } },
        ],
      }
    : {};

  const where = {
    AND: [statusWhere, searchWhere],
  };

  const [filteredTotal, total, active, revoked] = await Promise.all([
    prisma.invitation.count({ where }),
    prisma.invitation.count(),
    prisma.invitation.count({ where: activeWhere }),
    prisma.invitation.count({ where: { revokedAt: { not: null } } }),
  ]);

  const pagination = buildPaginationMeta(filteredTotal, input.page, input.pageSize);
  const rows =
    filteredTotal === 0
      ? []
      : await prisma.invitation.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (pagination.page - 1) * pagination.pageSize,
          take: pagination.pageSize,
        });

  return {
    invitations: rows.map(toSummary),
    pagination,
    summary: {
      total,
      active,
      inactive: Math.max(0, total - active),
      revoked,
    },
  };
}

export async function revokeInvitation(id: string): Promise<InvitationSummary> {
  if (!isUuid(id)) {
    throw new ForbiddenError("邀请码不存在");
  }

  const existing = await prisma.invitation.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, "NOT_FOUND", "邀请码不存在");
  }

  const updated = await prisma.invitation.update({
    where: { id },
    data: { revokedAt: existing.revokedAt ?? new Date() },
  });
  return toSummary(updated);
}
