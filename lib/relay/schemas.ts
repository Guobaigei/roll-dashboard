import { z } from "zod";

export const COMPANION_WORKSPACE_STATUSES = ["pending", "paired", "expired", "revoked"] as const;
export type CompanionWorkspaceStatus = (typeof COMPANION_WORKSPACE_STATUSES)[number];

export const COMPANION_PLATFORMS = ["darwin", "win32", "linux"] as const;
export type CompanionPlatform = (typeof COMPANION_PLATFORMS)[number];

export const RELAY_WIRE_VERSIONS = ["1.1", "1.2", "1.3", "1.4"] as const;
export type RelayWireVersion = (typeof RELAY_WIRE_VERSIONS)[number];

export const ROLL_RELAY_SUBJECT_PREFIX = "roll:";

export const WorkspaceIdParamSchema = z.string().uuid("无效的 Workspace ID");

const trimmedOptionalText = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined));

export const CreateCompanionEnrollmentSchema = z.object({
  deviceName: trimmedOptionalText(128),
  workspacePath: trimmedOptionalText(1024),
  platform: z.enum(COMPANION_PLATFORMS).optional(),
});

export const ConfirmCompanionWorkspaceSchema = z.object({
  deviceId: z.string().uuid("无效的 Device ID"),
  deviceName: trimmedOptionalText(128),
  workspacePath: trimmedOptionalText(1024),
  platform: z.enum(COMPANION_PLATFORMS).optional(),
});

export const UpdateCompanionWorkspaceSchema = z.object({
  deviceName: z.string().trim().min(1, "设备名称不能为空").max(128, "设备名称不能超过 128 个字符"),
});

export const CreateBrowserSessionSchema = z.object({
  workspaceId: z.string().uuid("无效的 Workspace ID"),
  supportedRelayProtocolVersions: z
    .array(z.enum(RELAY_WIRE_VERSIONS))
    .min(1, "至少需要指定一个 Relay 协议版本")
    .max(RELAY_WIRE_VERSIONS.length)
    .refine((items) => new Set(items).size === items.length, {
      message: "supportedRelayProtocolVersions 不能包含重复项",
    })
    .optional(),
});

export type RelayPairingSnapshot = {
  workspaceId: string;
  deviceId: string | null;
  subject: string | null;
  name: string;
  note: string;
  status: CompanionWorkspaceStatus;
  createdAt: string | null;
  expiresAt: string | null;
  consumedAt: string | null;
  enrolledAt: string | null;
  revokedAt: string | null;
  updatedAt: string;
  online: boolean;
};

export function formatRollRelaySubject(userId: string): string {
  return `${ROLL_RELAY_SUBJECT_PREFIX}${userId}`;
}

export function isRollRelaySubjectForUser(
  subject: string | null | undefined,
  userId: string,
): boolean {
  return subject === formatRollRelaySubject(userId);
}

export function parseIsoDate(value: string | null | undefined): Date | null {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function deriveCompanionSyncPatch(
  local: {
    status: string;
    deviceId: string | null;
    enrolledAt: Date | null;
    revokedAt: Date | null;
    codeExpiresAt: Date | null;
  },
  remote: RelayPairingSnapshot | null,
  now: Date = new Date(),
): {
  status: CompanionWorkspaceStatus;
  deviceId: string | null;
  enrolledAt: Date | null;
  revokedAt: Date | null;
  online: boolean;
  changed: boolean;
} {
  const localStatus: CompanionWorkspaceStatus = isCompanionWorkspaceStatus(local.status)
    ? local.status
    : "pending";

  if (!remote) {
    if (localStatus === "pending" && local.codeExpiresAt && local.codeExpiresAt <= now) {
      return {
        status: "expired",
        deviceId: local.deviceId,
        enrolledAt: local.enrolledAt,
        revokedAt: local.revokedAt,
        online: false,
        changed: true,
      };
    }

    if (localStatus === "paired") {
      return {
        status: "revoked",
        deviceId: local.deviceId,
        enrolledAt: local.enrolledAt,
        revokedAt: local.revokedAt ?? now,
        online: false,
        changed: true,
      };
    }

    return {
      status: localStatus,
      deviceId: local.deviceId,
      enrolledAt: local.enrolledAt,
      revokedAt: local.revokedAt,
      online: false,
      changed: false,
    };
  }

  // Once revoked locally, never regress back to pending or paired.
  const nextStatus: CompanionWorkspaceStatus =
    localStatus === "revoked" ? "revoked" : remote.status;
  const nextDeviceId = remote.deviceId ?? local.deviceId;
  const nextEnrolledAt = parseIsoDate(remote.enrolledAt) ?? local.enrolledAt;
  const nextRevokedAt =
    nextStatus === "revoked"
      ? (parseIsoDate(remote.revokedAt) ?? local.revokedAt ?? now)
      : local.revokedAt;
  const online = nextStatus === "paired" && remote.online;

  const changed =
    nextStatus !== localStatus ||
    nextDeviceId !== local.deviceId ||
    nextEnrolledAt?.getTime() !== local.enrolledAt?.getTime() ||
    nextRevokedAt?.getTime() !== local.revokedAt?.getTime();

  return {
    status: nextStatus,
    deviceId: nextDeviceId,
    enrolledAt: nextEnrolledAt,
    revokedAt: nextRevokedAt,
    online,
    changed,
  };
}

function isCompanionWorkspaceStatus(value: string): value is CompanionWorkspaceStatus {
  return value === "pending" || value === "paired" || value === "expired" || value === "revoked";
}
