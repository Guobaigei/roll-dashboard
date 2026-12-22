import "server-only";

import type { UserCompanionWorkspace } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { AppError } from "@/lib/http/errors";
import { createRollRelayClient, getRelayPublicHost } from "@/lib/relay/client";
import {
  type CompanionPlatform,
  type CompanionWorkspaceStatus,
  deriveCompanionSyncPatch,
  formatRollRelaySubject,
  isRollRelaySubjectForUser,
  parseIsoDate,
  type RelayWireVersion,
} from "@/lib/relay/schemas";

const ACTIVE_LIST_LIMIT = 100;
const HISTORY_LIST_LIMIT = 20;
const SYNC_CONCURRENCY = 5;

export type CompanionWorkspaceDto = {
  id: string;
  workspaceId: string;
  deviceId: string | null;
  deviceName: string;
  workspacePath: string | null;
  platform: string | null;
  status: CompanionWorkspaceStatus;
  online: boolean;
  codeExpiresAt: string | null;
  enrolledAt: string | null;
  revokedAt: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

function toWorkspaceDto(
  row: UserCompanionWorkspace,
  online: boolean,
  statusOverride?: CompanionWorkspaceStatus,
): CompanionWorkspaceDto {
  const status =
    statusOverride ??
    (row.status === "pending" ||
    row.status === "paired" ||
    row.status === "expired" ||
    row.status === "revoked"
      ? row.status
      : "pending");

  return {
    id: row.id,
    workspaceId: row.workspaceId,
    deviceId: row.deviceId,
    deviceName: row.deviceName,
    workspacePath: row.workspacePath,
    platform: row.platform,
    status,
    online: status === "paired" && online,
    codeExpiresAt: row.codeExpiresAt ? row.codeExpiresAt.toISOString() : null,
    enrolledAt: row.enrolledAt ? row.enrolledAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    lastSyncedAt: row.lastSyncedAt ? row.lastSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) {
    return [];
  }

  const results = new Array<R>(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(items[index]);
    }
  }

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

export async function issueCompanionEnrollmentForUser(input: {
  userId: string;
  deviceName?: string;
  workspacePath?: string;
  platform?: CompanionPlatform;
}) {
  const relayClient = createRollRelayClient();
  const relaySubject = formatRollRelaySubject(input.userId);
  const issued = await relayClient.issueDeviceEnrollment(relaySubject);
  const expiresAt = parseIsoDate(issued.expiresAt);

  const record = await prisma.userCompanionWorkspace.create({
    data: {
      userId: input.userId,
      workspaceId: issued.workspaceId,
      relaySubject,
      deviceName: input.deviceName ?? "",
      workspacePath: input.workspacePath ?? null,
      platform: input.platform ?? null,
      status: "pending",
      codeExpiresAt: expiresAt,
    },
  });

  if (input.deviceName) {
    await relayClient
      .updatePairingName(issued.workspaceId, input.deviceName)
      .catch(() => undefined);
  }

  return {
    code: issued.code,
    workspaceId: issued.workspaceId,
    expiresAt: issued.expiresAt,
    relayHost: issued.relayHost,
    workspace: toWorkspaceDto(record, false),
  };
}

export async function confirmCompanionWorkspaceForUser(input: {
  userId: string;
  workspaceId: string;
  deviceId: string;
  deviceName?: string;
  workspacePath?: string;
  platform?: CompanionPlatform;
}): Promise<CompanionWorkspaceDto> {
  const existing = await prisma.userCompanionWorkspace.findFirst({
    where: {
      userId: input.userId,
      workspaceId: input.workspaceId,
    },
  });

  if (!existing) {
    throw new AppError(404, "WORKSPACE_NOT_FOUND", "未找到该 Companion 设备绑定记录");
  }

  if (existing.status === "revoked") {
    throw new AppError(409, "WORKSPACE_REVOKED", "该设备绑定已被吊销，请重新发起绑定");
  }

  const relayClient = createRollRelayClient();
  const remote = await relayClient.getPairing(input.workspaceId);

  if (
    !remote ||
    remote.status !== "paired" ||
    remote.deviceId !== input.deviceId ||
    (remote.subject !== null && !isRollRelaySubjectForUser(remote.subject, input.userId))
  ) {
    throw new AppError(409, "ENROLLMENT_NOT_CONFIRMED", "Relay 尚未确认该设备已完成配对兑换");
  }

  const now = new Date();
  const nextDeviceName = input.deviceName ?? (existing.deviceName || remote.name || "");
  const updated = await prisma.userCompanionWorkspace.update({
    where: { id: existing.id },
    data: {
      deviceId: input.deviceId,
      deviceName: nextDeviceName,
      workspacePath: input.workspacePath ?? existing.workspacePath,
      platform: input.platform ?? existing.platform,
      status: "paired",
      enrolledAt: parseIsoDate(remote.enrolledAt) ?? existing.enrolledAt ?? now,
      lastSyncedAt: now,
    },
  });

  if (nextDeviceName && nextDeviceName !== remote.name) {
    await relayClient.updatePairingName(input.workspaceId, nextDeviceName).catch(() => undefined);
  }

  return toWorkspaceDto(updated, remote.online);
}

export async function listCompanionWorkspacesForUser(userId: string): Promise<{
  workspaces: CompanionWorkspaceDto[];
  relayHost: string;
  relayStatusUnavailable: boolean;
}> {
  const [activeRows, historyRows] = await Promise.all([
    prisma.userCompanionWorkspace.findMany({
      where: {
        userId,
        status: { in: ["paired", "pending"] },
      },
      orderBy: [{ createdAt: "desc" }],
      take: ACTIVE_LIST_LIMIT,
    }),
    prisma.userCompanionWorkspace.findMany({
      where: {
        userId,
        status: { in: ["revoked", "expired"] },
      },
      orderBy: [{ updatedAt: "desc" }],
      take: HISTORY_LIST_LIMIT,
    }),
  ]);
  const rows = [...activeRows, ...historyRows];

  const relayHost = getRelayPublicHost();
  if (rows.length === 0) {
    return {
      workspaces: [],
      relayHost,
      relayStatusUnavailable: false,
    };
  }

  let relayClient: ReturnType<typeof createRollRelayClient> | null = null;
  let relayStatusUnavailable = false;
  try {
    relayClient = createRollRelayClient();
  } catch {
    relayStatusUnavailable = true;
  }

  const now = new Date();
  const activeRelayClient = relayClient;
  const synced = await mapWithConcurrency(rows, SYNC_CONCURRENCY, async (row) => {
    const shouldQueryRelay =
      activeRelayClient !== null && (row.status === "pending" || row.status === "paired");

    if (!shouldQueryRelay || !activeRelayClient) {
      if (row.status === "pending" && row.codeExpiresAt && row.codeExpiresAt <= now) {
        const expired = await prisma.userCompanionWorkspace.update({
          where: { id: row.id },
          data: { status: "expired" },
        });
        return toWorkspaceDto(expired, false);
      }
      return toWorkspaceDto(row, false);
    }

    try {
      const remote = await activeRelayClient.getPairing(row.workspaceId);
      const patch = deriveCompanionSyncPatch(row, remote, now);
      if (patch.changed) {
        const updated = await prisma.userCompanionWorkspace.update({
          where: { id: row.id },
          data: {
            status: patch.status,
            deviceId: patch.deviceId,
            enrolledAt: patch.enrolledAt,
            revokedAt: patch.revokedAt,
            lastSyncedAt: now,
          },
        });
        return toWorkspaceDto(updated, patch.online);
      }

      return toWorkspaceDto(row, patch.online, patch.status);
    } catch {
      relayStatusUnavailable = true;
      if (row.status === "pending" && row.codeExpiresAt && row.codeExpiresAt <= now) {
        return toWorkspaceDto(row, false, "expired");
      }
      return toWorkspaceDto(row, false);
    }
  });

  return {
    workspaces: synced,
    relayHost,
    relayStatusUnavailable,
  };
}

export async function renameCompanionWorkspaceForUser(input: {
  userId: string;
  workspaceId: string;
  deviceName: string;
}): Promise<CompanionWorkspaceDto> {
  const existing = await prisma.userCompanionWorkspace.findFirst({
    where: {
      userId: input.userId,
      workspaceId: input.workspaceId,
    },
  });

  if (!existing) {
    throw new AppError(404, "WORKSPACE_NOT_FOUND", "未找到该 Companion 设备");
  }

  const updated = await prisma.userCompanionWorkspace.update({
    where: { id: existing.id },
    data: {
      deviceName: input.deviceName,
    },
  });

  let online = false;
  try {
    const relayClient = createRollRelayClient();
    await relayClient.updatePairingName(input.workspaceId, input.deviceName);
    const remote = await relayClient.getPairing(input.workspaceId);
    online = remote?.status === "paired" && remote.online;
  } catch {
    // Non-fatal: local rename already succeeded; Relay display name sync is best-effort.
  }

  return toWorkspaceDto(updated, online);
}

export async function revokeCompanionWorkspaceForUser(input: {
  userId: string;
  workspaceId: string;
}): Promise<CompanionWorkspaceDto> {
  const existing = await prisma.userCompanionWorkspace.findFirst({
    where: {
      userId: input.userId,
      workspaceId: input.workspaceId,
    },
  });

  if (!existing) {
    throw new AppError(404, "WORKSPACE_NOT_FOUND", "未找到该 Companion 设备");
  }

  if (existing.status === "revoked") {
    return toWorkspaceDto(existing, false);
  }

  const relayClient = createRollRelayClient();
  await relayClient.revokePairing(input.workspaceId);

  const now = new Date();
  const updated = await prisma.userCompanionWorkspace.update({
    where: { id: existing.id },
    data: {
      status: "revoked",
      revokedAt: existing.revokedAt ?? now,
      lastSyncedAt: now,
    },
  });

  return toWorkspaceDto(updated, false);
}

export async function createBrowserSessionForUser(input: {
  userId: string;
  workspaceId: string;
  supportedRelayProtocolVersions?: RelayWireVersion[];
}): Promise<{
  connectUrl: string;
  expiresAt: string;
  workspaceId: string;
}> {
  const existing = await prisma.userCompanionWorkspace.findFirst({
    where: {
      userId: input.userId,
      workspaceId: input.workspaceId,
    },
  });

  if (!existing) {
    throw new AppError(404, "WORKSPACE_NOT_FOUND", "未找到该 Companion 设备");
  }

  if (existing.status === "revoked") {
    throw new AppError(409, "WORKSPACE_REVOKED", "该设备绑定已被解除");
  }

  if (existing.status === "expired") {
    throw new AppError(409, "WORKSPACE_EXPIRED", "该配对记录已过期，请重新绑定");
  }

  const relayClient = createRollRelayClient();
  const remote = await relayClient.getPairing(input.workspaceId);
  if (
    remote &&
    remote.subject !== null &&
    !isRollRelaySubjectForUser(remote.subject, input.userId)
  ) {
    throw new AppError(404, "WORKSPACE_NOT_FOUND", "未找到该 Companion 设备");
  }
  const now = new Date();
  const patch = deriveCompanionSyncPatch(existing, remote, now);

  if (patch.changed) {
    await prisma.userCompanionWorkspace.update({
      where: { id: existing.id },
      data: {
        status: patch.status,
        deviceId: patch.deviceId,
        enrolledAt: patch.enrolledAt,
        revokedAt: patch.revokedAt,
        lastSyncedAt: now,
      },
    });
  }

  if (patch.status === "revoked") {
    throw new AppError(409, "WORKSPACE_REVOKED", "该设备绑定已被解除");
  }
  if (patch.status !== "paired") {
    throw new AppError(409, "WORKSPACE_NOT_PAIRED", "该设备尚未完成配对绑定");
  }

  const session = await relayClient.createBrowserSession({
    workspaceId: input.workspaceId,
    supportedRelayProtocolVersions: input.supportedRelayProtocolVersions,
  });

  return {
    ...session,
    workspaceId: input.workspaceId,
  };
}
