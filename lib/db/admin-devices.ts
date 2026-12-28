import "server-only";

import { maskEmail, maskPhone, type RollUserRole } from "@/lib/auth/identifier";
import { prisma } from "@/lib/db/prisma";
import { buildPaginationMeta, type PaginationMeta } from "@/lib/http/pagination";
import { isUuid } from "@/lib/validation/uuid";

export const COMPANION_DEVICE_STATUSES = ["pending", "paired", "revoked", "expired"] as const;
export type CompanionDeviceStatus = (typeof COMPANION_DEVICE_STATUSES)[number];

export type AdminDevicesPageSummary = {
  totalDevices: number;
  pairedDevices: number;
};

export type AdminDevicesPageResult = {
  devices: AdminDeviceRecord[];
  pagination: PaginationMeta;
  summary: AdminDevicesPageSummary;
};

export type AdminDeviceRecord = {
  id: string;
  workspaceId: string;
  deviceId: string | null;
  deviceName: string;
  workspacePath: string | null;
  platform: string | null;
  status: string;
  enrolledAt: string | null;
  revokedAt: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
  userId: string;
  userDisplayName: string;
  userIdentifier: string;
  userRole: RollUserRole;
};

function asRole(value: string): RollUserRole {
  return value === "admin" || value === "operator" ? value : "user";
}

function buildAdminDeviceWhere(filters?: { status?: string; q?: string }) {
  const query = filters?.q?.trim();
  const searchWhere = query
    ? {
        OR: [
          { deviceName: { contains: query, mode: "insensitive" as const } },
          { workspacePath: { contains: query, mode: "insensitive" as const } },
          { platform: { contains: query, mode: "insensitive" as const } },
          { user: { displayName: { contains: query, mode: "insensitive" as const } } },
          {
            user: {
              identities: {
                some: { identifier: { contains: query, mode: "insensitive" as const } },
              },
            },
          },
          ...(isUuid(query) ? [{ workspaceId: query }] : []),
        ],
      }
    : {};

  return {
    ...(filters?.status && filters.status !== "all" ? { status: filters.status } : {}),
    ...searchWhere,
  };
}

const ADMIN_DEVICE_INCLUDE = {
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
};

function mapAdminDeviceRow(row: {
  id: string;
  workspaceId: string;
  deviceId: string | null;
  deviceName: string;
  workspacePath: string | null;
  platform: string | null;
  status: string;
  enrolledAt: Date | null;
  revokedAt: Date | null;
  lastSyncedAt: Date | null;
  createdAt: Date;
  userId: string;
  user: {
    displayName: string;
    role: string;
    identities: Array<{ type: string; identifier: string }>;
  };
}): AdminDeviceRecord {
  const phone = row.user.identities.find((item) => item.type === "phone")?.identifier ?? null;
  const email = row.user.identities.find((item) => item.type === "email")?.identifier ?? null;

  return {
    id: row.id,
    workspaceId: row.workspaceId,
    deviceId: row.deviceId,
    deviceName: row.deviceName,
    workspacePath: row.workspacePath,
    platform: row.platform,
    status: row.status,
    enrolledAt: row.enrolledAt ? row.enrolledAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    lastSyncedAt: row.lastSyncedAt ? row.lastSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    userId: row.userId,
    userDisplayName: row.user.displayName,
    userIdentifier: maskPhone(phone) ?? maskEmail(email) ?? row.userId.slice(0, 8),
    userRole: asRole(row.user.role),
  };
}

export async function listAdminDevices(filters?: {
  status?: string;
  q?: string;
}): Promise<AdminDeviceRecord[]> {
  const query = filters?.q?.trim();
  const rows = await prisma.userCompanionWorkspace.findMany({
    where: buildAdminDeviceWhere(filters),
    include: ADMIN_DEVICE_INCLUDE,
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: 250,
  });

  const records = rows.map(mapAdminDeviceRow);
  const lowered = query?.toLowerCase();
  if (!lowered) {
    return records;
  }

  return records.filter((item) =>
    [
      item.deviceName,
      item.workspaceId,
      item.workspacePath ?? "",
      item.platform ?? "",
      item.userDisplayName,
      item.userIdentifier,
    ]
      .join(" ")
      .toLowerCase()
      .includes(lowered),
  );
}

export async function listAdminDevicesPage(input: {
  status?: string;
  q?: string;
  page: number;
  pageSize: number;
}): Promise<AdminDevicesPageResult> {
  const where = buildAdminDeviceWhere(input);
  const [filteredTotal, totalDevices, pairedDevices] = await Promise.all([
    prisma.userCompanionWorkspace.count({ where }),
    prisma.userCompanionWorkspace.count(),
    prisma.userCompanionWorkspace.count({ where: { status: "paired" } }),
  ]);

  const pagination = buildPaginationMeta(filteredTotal, input.page, input.pageSize);
  const rows =
    filteredTotal === 0
      ? []
      : await prisma.userCompanionWorkspace.findMany({
          where,
          include: ADMIN_DEVICE_INCLUDE,
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          skip: (pagination.page - 1) * pagination.pageSize,
          take: pagination.pageSize,
        });

  return {
    devices: rows.map(mapAdminDeviceRow),
    pagination,
    summary: {
      totalDevices,
      pairedDevices,
    },
  };
}
