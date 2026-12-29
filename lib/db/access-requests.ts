import "server-only";

import {
  type AccessRequestStatus,
  buildInvitationShareMessage,
  normalizeAccessRequestSource,
} from "@/lib/access-requests/schemas";
import { generateInviteCode, maskPhone, type RollUserRole, sha256Hex } from "@/lib/auth/identifier";
import { getAuthIssuer } from "@/lib/auth/jwt";
import { prisma } from "@/lib/db/prisma";
import type { InvitationSummary } from "@/lib/db/types";
import { AppError } from "@/lib/http/errors";
import { buildPaginationMeta, type PaginationMeta } from "@/lib/http/pagination";
import { isUuid } from "@/lib/validation/uuid";

const FEISHU_RESEND_COOLDOWN_MS = 10 * 60 * 1000;

export type AccessRequestStatusFilter = "all" | AccessRequestStatus;

export type AccessRequestExistingUser = {
  id: string;
  displayName: string;
  status: string;
};

export type AccessRequestIssuedInvitation = {
  id: string;
  codePrefix: string;
  role: RollUserRole;
  maxUses: number;
  usedCount: number;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
};

export type AdminAccessRequestItem = {
  id: string;
  phone: string;
  maskedPhone: string;
  name: string;
  company: string;
  wechatId: string | null;
  note: string | null;
  source: string;
  status: AccessRequestStatus;
  reviewNote: string | null;
  reviewedAt: string | null;
  reviewedByDisplayName: string | null;
  issuedInvitation: AccessRequestIssuedInvitation | null;
  existingUser: AccessRequestExistingUser | null;
  feishuNotifiedAt: string | null;
  feishuLastError: string | null;
  submissionCount: number;
  createdAt: string;
  updatedAt: string;
};

export type AdminAccessRequestsPageSummary = {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
};

export type AdminAccessRequestsPageResult = {
  requests: AdminAccessRequestItem[];
  pagination: PaginationMeta;
  summary: AdminAccessRequestsPageSummary;
};

export type SubmitAccessRequestResult = {
  request: {
    id: string;
    phone: string;
    maskedPhone: string;
    name: string;
    company: string;
    wechatId: string | null;
    note: string | null;
    source: string;
    submissionCount: number;
    createdAt: string;
  };
  deduplicated: boolean;
  shouldNotifyFeishu: boolean;
  existingUserDisplayName: string | null;
};

export type IssuedAccessRequestInvitationResult = {
  request: AdminAccessRequestItem;
  invitation: InvitationSummary;
  inviteCode: string;
  registerUrl: string;
  shareMessage: string;
};

function asRole(value: string): RollUserRole {
  return value === "admin" || value === "operator" ? value : "user";
}

function asStatus(value: string): AccessRequestStatus {
  if (value === "approved" || value === "rejected") return value;
  return "pending";
}

const ACCESS_REQUEST_INCLUDE = {
  reviewedBy: {
    select: { displayName: true },
  },
  issuedInvitation: {
    select: {
      id: true,
      codePrefix: true,
      role: true,
      maxUses: true,
      usedCount: true,
      expiresAt: true,
      revokedAt: true,
      createdAt: true,
    },
  },
};

type AccessRequestRow = {
  id: string;
  phone: string;
  name: string;
  company: string;
  wechatId: string | null;
  note: string | null;
  source: string;
  status: string;
  reviewNote: string | null;
  reviewedAt: Date | null;
  feishuNotifiedAt: Date | null;
  feishuLastError: string | null;
  submissionCount: number;
  createdAt: Date;
  updatedAt: Date;
  reviewedBy: { displayName: string } | null;
  issuedInvitation: {
    id: string;
    codePrefix: string;
    role: string;
    maxUses: number;
    usedCount: number;
    expiresAt: Date;
    revokedAt: Date | null;
    createdAt: Date;
  } | null;
};

function mapAccessRequestRow(
  row: AccessRequestRow,
  existingUserMap: Map<string, AccessRequestExistingUser>,
): AdminAccessRequestItem {
  return {
    id: row.id,
    phone: row.phone,
    maskedPhone: maskPhone(row.phone) ?? row.phone,
    name: row.name,
    company: row.company,
    wechatId: row.wechatId,
    note: row.note,
    source: row.source,
    status: asStatus(row.status),
    reviewNote: row.reviewNote,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    reviewedByDisplayName: row.reviewedBy?.displayName ?? null,
    issuedInvitation: row.issuedInvitation
      ? {
          id: row.issuedInvitation.id,
          codePrefix: row.issuedInvitation.codePrefix,
          role: asRole(row.issuedInvitation.role),
          maxUses: row.issuedInvitation.maxUses,
          usedCount: row.issuedInvitation.usedCount,
          expiresAt: row.issuedInvitation.expiresAt.toISOString(),
          revokedAt: row.issuedInvitation.revokedAt
            ? row.issuedInvitation.revokedAt.toISOString()
            : null,
          createdAt: row.issuedInvitation.createdAt.toISOString(),
        }
      : null,
    existingUser: existingUserMap.get(row.phone) ?? null,
    feishuNotifiedAt: row.feishuNotifiedAt ? row.feishuNotifiedAt.toISOString() : null,
    feishuLastError: row.feishuLastError,
    submissionCount: row.submissionCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function lookupExistingUsersByPhones(
  phones: readonly string[],
): Promise<Map<string, AccessRequestExistingUser>> {
  const uniquePhones = [...new Set(phones.filter(Boolean))];
  const map = new Map<string, AccessRequestExistingUser>();
  if (uniquePhones.length === 0) return map;

  const identities = await prisma.userIdentity.findMany({
    where: {
      type: "phone",
      identifier: { in: uniquePhones },
    },
    select: {
      identifier: true,
      user: {
        select: {
          id: true,
          displayName: true,
          status: true,
        },
      },
    },
  });

  for (const identity of identities) {
    map.set(identity.identifier, {
      id: identity.user.id,
      displayName: identity.user.displayName,
      status: identity.user.status,
    });
  }
  return map;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

async function updateExistingPendingRequest(
  existingPending: {
    id: string;
    wechatId: string | null;
    note: string | null;
    submissionCount: number;
  },
  input: {
    name: string;
    company: string;
    wechatId?: string;
    note?: string;
  },
  source: string,
  now: Date,
  existingUserDisplayName: string | null,
): Promise<SubmitAccessRequestResult> {
  const updated = await prisma.accessRequest.update({
    where: { id: existingPending.id },
    data: {
      name: input.name,
      company: input.company,
      wechatId: input.wechatId ?? existingPending.wechatId,
      note: input.note ?? existingPending.note,
      source,
      submissionCount: existingPending.submissionCount + 1,
    },
  });

  const lastNotifiedAt = updated.feishuNotifiedAt?.getTime() ?? 0;
  const shouldNotifyFeishu =
    !updated.feishuNotifiedAt || now.getTime() - lastNotifiedAt >= FEISHU_RESEND_COOLDOWN_MS;

  return {
    request: {
      id: updated.id,
      phone: updated.phone,
      maskedPhone: maskPhone(updated.phone) ?? updated.phone,
      name: updated.name,
      company: updated.company,
      wechatId: updated.wechatId,
      note: updated.note,
      source: updated.source,
      submissionCount: updated.submissionCount,
      createdAt: updated.createdAt.toISOString(),
    },
    deduplicated: true,
    shouldNotifyFeishu,
    existingUserDisplayName,
  };
}

export async function submitAccessRequest(input: {
  phone: string;
  name: string;
  company: string;
  wechatId?: string;
  note?: string;
  source?: string;
}): Promise<SubmitAccessRequestResult> {
  const source = normalizeAccessRequestSource(input.source);
  const now = new Date();

  const [existingPending, existingUserMap] = await Promise.all([
    prisma.accessRequest.findFirst({
      where: {
        phone: input.phone,
        status: "pending",
      },
      orderBy: [{ createdAt: "desc" }],
    }),
    lookupExistingUsersByPhones([input.phone]),
  ]);

  const existingUserDisplayName = existingUserMap.get(input.phone)?.displayName ?? null;

  if (existingPending) {
    return updateExistingPendingRequest(
      existingPending,
      input,
      source,
      now,
      existingUserDisplayName,
    );
  }

  try {
    const created = await prisma.accessRequest.create({
      data: {
        phone: input.phone,
        name: input.name,
        company: input.company,
        wechatId: input.wechatId ?? null,
        note: input.note ?? null,
        source,
        status: "pending",
        submissionCount: 1,
      },
    });

    return {
      request: {
        id: created.id,
        phone: created.phone,
        maskedPhone: maskPhone(created.phone) ?? created.phone,
        name: created.name,
        company: created.company,
        wechatId: created.wechatId,
        note: created.note,
        source: created.source,
        submissionCount: created.submissionCount,
        createdAt: created.createdAt.toISOString(),
      },
      deduplicated: false,
      shouldNotifyFeishu: true,
      existingUserDisplayName,
    };
  } catch (error) {
    if (!isUniqueConstraintError(error)) {
      throw error;
    }

    const racedPending = await prisma.accessRequest.findFirst({
      where: {
        phone: input.phone,
        status: "pending",
      },
      orderBy: [{ createdAt: "desc" }],
    });
    if (!racedPending) {
      throw error;
    }

    return updateExistingPendingRequest(racedPending, input, source, now, existingUserDisplayName);
  }
}

export async function recordAccessRequestFeishuResult(
  id: string,
  result: { ok: true } | { ok: false; error: string },
): Promise<void> {
  if (result.ok) {
    await prisma.accessRequest.update({
      where: { id },
      data: {
        feishuNotifiedAt: new Date(),
        feishuLastError: null,
      },
    });
    return;
  }

  await prisma.accessRequest.update({
    where: { id },
    data: {
      feishuLastError: result.error.slice(0, 500),
    },
  });
}

export async function getAdminAccessRequestById(id: string): Promise<AdminAccessRequestItem> {
  if (!isUuid(id)) {
    throw new AppError(404, "ACCESS_REQUEST_NOT_FOUND", "注册申请记录不存在");
  }

  const row = (await prisma.accessRequest.findUnique({
    where: { id },
    include: ACCESS_REQUEST_INCLUDE,
  })) as AccessRequestRow | null;

  if (!row) {
    throw new AppError(404, "ACCESS_REQUEST_NOT_FOUND", "注册申请记录不存在");
  }

  const existingUserMap = await lookupExistingUsersByPhones([row.phone]);
  return mapAccessRequestRow(row, existingUserMap);
}

export async function listAdminAccessRequestsPage(input: {
  status?: AccessRequestStatusFilter;
  q?: string;
  page: number;
  pageSize: number;
}): Promise<AdminAccessRequestsPageResult> {
  const query = input.q?.trim();
  const statusWhere = input.status && input.status !== "all" ? { status: input.status } : {};
  const searchWhere = query
    ? {
        OR: [
          { name: { contains: query, mode: "insensitive" as const } },
          { phone: { contains: query, mode: "insensitive" as const } },
          { company: { contains: query, mode: "insensitive" as const } },
          { wechatId: { contains: query, mode: "insensitive" as const } },
          { note: { contains: query, mode: "insensitive" as const } },
          { source: { contains: query, mode: "insensitive" as const } },
        ],
      }
    : {};

  const where = {
    ...statusWhere,
    ...searchWhere,
  };

  const [filteredTotal, total, pending, approved, rejected] = await Promise.all([
    prisma.accessRequest.count({ where }),
    prisma.accessRequest.count(),
    prisma.accessRequest.count({ where: { status: "pending" } }),
    prisma.accessRequest.count({ where: { status: "approved" } }),
    prisma.accessRequest.count({ where: { status: "rejected" } }),
  ]);

  const pagination = buildPaginationMeta(filteredTotal, input.page, input.pageSize);
  const rows =
    filteredTotal === 0
      ? []
      : ((await prisma.accessRequest.findMany({
          where,
          include: ACCESS_REQUEST_INCLUDE,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (pagination.page - 1) * pagination.pageSize,
          take: pagination.pageSize,
        })) as AccessRequestRow[]);

  const existingUserMap = await lookupExistingUsersByPhones(rows.map((row) => row.phone));

  return {
    requests: rows.map((row) => mapAccessRequestRow(row, existingUserMap)),
    pagination,
    summary: {
      total,
      pending,
      approved,
      rejected,
    },
  };
}

export async function issueInvitationForAccessRequest(input: {
  requestId: string;
  actorUserId: string;
  role: RollUserRole;
  bindPhone: boolean;
  maxUses: number;
  expiresInDays: number;
  note?: string;
}): Promise<IssuedAccessRequestInvitationResult> {
  if (!isUuid(input.requestId)) {
    throw new AppError(404, "ACCESS_REQUEST_NOT_FOUND", "注册申请记录不存在");
  }

  const now = new Date();
  const plainCode = generateInviteCode();
  const expiresAt = new Date(now.getTime() + input.expiresInDays * 24 * 60 * 60 * 1000);

  const { updatedRequest, createdInvitation } = await prisma.$transaction(async (tx) => {
    if (typeof tx.$queryRaw === "function") {
      await tx.$queryRaw`SELECT id FROM access_requests WHERE id = ${input.requestId}::uuid FOR UPDATE`;
    }

    const existing = await tx.accessRequest.findUnique({
      where: { id: input.requestId },
      include: ACCESS_REQUEST_INCLUDE,
    });

    if (!existing) {
      throw new AppError(404, "ACCESS_REQUEST_NOT_FOUND", "注册申请记录不存在");
    }

    const activeIssued = existing.issuedInvitation;
    const stillUsable = Boolean(
      activeIssued &&
        activeIssued.revokedAt === null &&
        activeIssued.usedCount < activeIssued.maxUses &&
        activeIssued.expiresAt.getTime() > now.getTime(),
    );

    if (stillUsable) {
      throw new AppError(
        409,
        "ACTIVE_INVITATION_EXISTS",
        `该申请已存在有效邀请码（${activeIssued?.codePrefix}-****）。如需重新签发，请先在邀请码列表吊销旧码。`,
      );
    }

    const defaultNote = [
      `${existing.company} - ${existing.name}`,
      existing.wechatId ? `微信：${existing.wechatId}` : null,
    ]
      .filter(Boolean)
      .join("｜")
      .slice(0, 240);

    const created = await tx.invitation.create({
      data: {
        codeHash: sha256Hex(plainCode),
        codePrefix: plainCode.slice(0, 9),
        role: input.role,
        boundPhone: input.bindPhone ? existing.phone : null,
        boundEmail: null,
        note: input.note?.trim() || defaultNote,
        maxUses: input.maxUses,
        expiresAt,
        createdByUserId: input.actorUserId,
      },
    });

    const updated = (await tx.accessRequest.update({
      where: { id: existing.id },
      data: {
        status: "approved",
        reviewedByUserId: input.actorUserId,
        reviewedAt: now,
        issuedInvitationId: created.id,
      },
      include: ACCESS_REQUEST_INCLUDE,
    })) as AccessRequestRow;

    return { updatedRequest: updated, createdInvitation: created };
  });

  const existingUserMap = await lookupExistingUsersByPhones([updatedRequest.phone]);
  const mappedRequest = mapAccessRequestRow(updatedRequest, existingUserMap);
  const issuer = getAuthIssuer().replace(/\/+$/, "");
  const registerUrl = `${issuer}/register?invite=${encodeURIComponent(plainCode)}`;

  const invitation: InvitationSummary = {
    id: createdInvitation.id,
    codePrefix: createdInvitation.codePrefix,
    role: asRole(createdInvitation.role),
    boundPhone: createdInvitation.boundPhone,
    boundEmail: createdInvitation.boundEmail,
    note: createdInvitation.note,
    maxUses: createdInvitation.maxUses,
    usedCount: createdInvitation.usedCount,
    expiresAt: createdInvitation.expiresAt.toISOString(),
    revokedAt: createdInvitation.revokedAt ? createdInvitation.revokedAt.toISOString() : null,
    createdAt: createdInvitation.createdAt.toISOString(),
  };

  return {
    request: mappedRequest,
    invitation,
    inviteCode: plainCode,
    registerUrl,
    shareMessage: buildInvitationShareMessage({
      name: mappedRequest.name,
      inviteCode: plainCode,
      registerUrl,
      expiresAt: invitation.expiresAt,
    }),
  };
}

export async function updateAccessRequestStatus(input: {
  requestId: string;
  actorUserId: string;
  status: "pending" | "rejected";
  reviewNote?: string;
}): Promise<AdminAccessRequestItem> {
  if (!isUuid(input.requestId)) {
    throw new AppError(404, "ACCESS_REQUEST_NOT_FOUND", "注册申请记录不存在");
  }

  // Check the status in the write so a concurrent approval cannot be overwritten.
  let updated: AccessRequestRow | undefined;
  try {
    const rows = (await prisma.accessRequest.updateManyAndReturn({
      where: { id: input.requestId, status: { not: "approved" } },
      data: {
        status: input.status,
        reviewNote: input.status === "rejected" ? input.reviewNote?.trim() || null : null,
        reviewedByUserId: input.status === "rejected" ? input.actorUserId : null,
        reviewedAt: input.status === "rejected" ? new Date() : null,
      },
      include: ACCESS_REQUEST_INCLUDE,
    })) as AccessRequestRow[];
    updated = rows[0];
  } catch (error) {
    if (input.status === "pending" && isUniqueConstraintError(error)) {
      throw new AppError(
        409,
        "PENDING_REQUEST_ALREADY_EXISTS",
        "该手机号当前已有待处理的新申请，无需恢复此历史记录",
      );
    }
    throw error;
  }

  if (!updated) {
    const existing = await prisma.accessRequest.findUnique({
      where: { id: input.requestId },
      select: { id: true },
    });
    if (!existing) {
      throw new AppError(404, "ACCESS_REQUEST_NOT_FOUND", "注册申请记录不存在");
    }
    throw new AppError(
      409,
      "INVALID_STATUS_TRANSITION",
      "已发码的申请记录不可更改为忽略或待处理状态",
    );
  }

  const existingUserMap = await lookupExistingUsersByPhones([updated.phone]);
  return mapAccessRequestRow(updated, existingUserMap);
}
