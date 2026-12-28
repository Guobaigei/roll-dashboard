import "server-only";

import { maskEmail, maskPhone, type RollUserRole } from "@/lib/auth/identifier";
import { prisma } from "@/lib/db/prisma";
import { isUuid } from "@/lib/validation/uuid";

export const COMPANION_DEVICE_STATUSES = ["pending", "paired", "revoked", "expired"] as const;
export type CompanionDeviceStatus = (typeof COMPANION_DEVICE_STATUSES)[number];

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

export async function listAdminDevices(filters?: {
  status?: string;
  q?: string;
}): Promise<AdminDeviceRecord[]> {
  const query = filters?.q?.trim();
  const searchWhere = query
    ? {
        OR: [
          { deviceName: { contains: query, mode: "insensitive" as const } },
          { workspacePath: { contains: query, mode: "insensitive" as const } },
          { platform: { contains: query, mode: "insensitive" as const } },
          { user: { displayName: { contains: query, mode: "insensitive" as const } } },
          ...(isUuid(query) ? [{ workspaceId: query }] : []),
        ],
      }
    : {};

  const rows = await prisma.userCompanionWorkspace.findMany({
    where: {
      ...(filters?.status && filters.status !== "all" ? { status: filters.status } : {}),
      ...searchWhere,
    },
    include: {
      user: {
        select: {
          displayName: true,
          role: true,
          identities: {
            where: { type: { in: ["phone", "email"] } },
            orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
            select: { type: true, identifier: true },
          },
        },
      },
    },
    orderBy: [{ updatedAt: "desc" }],
    take: 250,
  });

  const records = rows.map((row): AdminDeviceRecord => {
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
  });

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
