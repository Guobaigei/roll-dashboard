import "server-only";

import { signReplyAuthorityToken } from "@/lib/auth/jwt";
import { type ConsoleOnboardingSummary, resolveDefaultWorkspace } from "@/lib/console/onboarding";
import { toSafeUser } from "@/lib/db/operator-users";
import { prisma } from "@/lib/db/prisma";
import { getEffectiveReplyAuthorityGrantForUser } from "@/lib/db/reply-authority-grants";
import type { RollUserAccount } from "@/lib/db/types";
import { getClientTenant } from "@/lib/reply-authority/client";

async function resolveFirstTenantSummary(
  userId: string,
  tenantId: string,
  canReadConfig: boolean,
): Promise<{ tenantId: string; displayName: string }> {
  if (!canReadConfig) {
    return { tenantId, displayName: tenantId };
  }

  try {
    const { token } = await signReplyAuthorityToken({
      userId,
      tenantIds: [tenantId],
      scopes: ["tenant-config:read"],
    });
    const tenant = await getClientTenant(token, tenantId);
    return {
      tenantId,
      displayName: tenant.displayName?.trim() || tenantId,
    };
  } catch {
    // Never block onboarding landing when upstream Reply Authority is unreachable.
    return { tenantId, displayName: tenantId };
  }
}

export async function getConsoleOnboardingSummary(
  user: RollUserAccount,
): Promise<ConsoleOnboardingSummary> {
  const safeUser = toSafeUser(user);
  const now = new Date();

  const [grant, deviceRows, activeSessions, adminStats] = await Promise.all([
    getEffectiveReplyAuthorityGrantForUser(user.id),
    prisma.userCompanionWorkspace.findMany({
      where: {
        userId: user.id,
        status: { in: ["paired", "pending"] },
      },
      select: { status: true },
    }),
    prisma.authSession.findMany({
      where: {
        userId: user.id,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      select: {
        clientType: true,
        clientId: true,
      },
    }),
    user.role === "admin"
      ? Promise.all([
          prisma.rollUser.count({ where: { status: "active" } }),
          prisma.rollUser.count({ where: { status: "active", passwordHash: null } }),
          prisma.invitation.count({
            where: {
              revokedAt: null,
              expiresAt: { gt: now },
            },
          }),
          prisma.userReplyAuthorityGrant.count({ where: { revokedAt: null } }),
        ])
      : Promise.resolve(null),
  ]);

  const canReadConfig = grant.scopes.includes("tenant-config:read");
  const canReadPolicy = grant.scopes.includes("reply-policy:read");
  const firstTenantId = grant.tenantIds[0] ?? null;
  const firstTenant = firstTenantId
    ? await resolveFirstTenantSummary(user.id, firstTenantId, canReadConfig)
    : null;

  let pairedCount = 0;
  let pendingCount = 0;
  for (const row of deviceRows) {
    if (row.status === "paired") pairedCount += 1;
    else if (row.status === "pending") pendingCount += 1;
  }

  const hasCliOrDesktop = activeSessions.some(
    (session) =>
      session.clientType === "cli" ||
      session.clientType === "desktop" ||
      session.clientId === "roll-cli" ||
      session.clientId === "roll-desktop",
  );

  const defaultWorkspace = resolveDefaultWorkspace(user.role, grant.tenantIds.length);
  const maskedIdentifier = safeUser.maskedPhone ?? safeUser.maskedEmail ?? safeUser.displayName;

  return {
    role: user.role,
    defaultWorkspaceHref: defaultWorkspace.href,
    defaultWorkspaceLabel: defaultWorkspace.label,
    user: {
      id: safeUser.id,
      displayName: safeUser.displayName,
      hasPhone: Boolean(safeUser.phone),
      hasEmail: Boolean(safeUser.email),
      maskedIdentifier,
    },
    tenants: {
      grantedCount: grant.tenantIds.length,
      canReadConfig,
      canReadPolicy,
      firstTenant,
    },
    devices: {
      pairedCount,
      pendingCount,
    },
    sessions: {
      activeTotal: activeSessions.length,
      hasCliOrDesktop,
    },
    admin: adminStats
      ? {
          activeUserCount: adminStats[0],
          pendingSetupUserCount: adminStats[1],
          activeInvitationCount: adminStats[2],
          activeGrantCount: adminStats[3],
        }
      : null,
  };
}
