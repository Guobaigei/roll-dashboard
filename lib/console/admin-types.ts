import type { RollUserRole, RollUserStatus } from "@/lib/auth/identifier";
import type {
  EffectiveReplyAuthorityGrant,
  ReplyAuthorityAuthScope,
} from "@/lib/auth/reply-authority-exchange";

export type AdminUserSummary = {
  id: string;
  displayName: string;
  role: RollUserRole;
  status: RollUserStatus;
  hasPassword: boolean;
  phone: string | null;
  maskedPhone: string | null;
  email: string | null;
  maskedEmail: string | null;
  bossUsername: string | null;
  activeGrantCount: number;
  effectiveTenantCount: number;
  activeSessionCount: number;
  activeDeviceCount: number;
  hasPendingSetupLink: boolean;
  createdAt: string;
  updatedAt: string;
};

export type AdminUserIdentityItem = {
  id: string;
  type: string;
  identifier: string;
  isPrimary: boolean;
  verifiedAt: string | null;
};

export type AdminUserSessionSummary = {
  id: string;
  clientType: string;
  clientId: string;
  deviceName: string | null;
  lastUsedAt: string;
  expiresAt: string;
  createdAt: string;
};

export type AdminUserDeviceSummary = {
  id: string;
  workspaceId: string;
  deviceName: string;
  platform: string | null;
  status: string;
  enrolledAt: string | null;
  lastSyncedAt: string | null;
};

export type AdminGrantListItem = {
  id: string;
  userId: string;
  userDisplayName: string;
  userIdentifier: string;
  userRole: RollUserRole;
  tenantIds: string[];
  scopes: ReplyAuthorityAuthScope[];
  note: string | null;
  grantedByUserId: string | null;
  grantedByDisplayName: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AdminUserDetail = {
  user: AdminUserSummary;
  identities: AdminUserIdentityItem[];
  effectiveGrant: EffectiveReplyAuthorityGrant;
  grants: Array<{
    id: string;
    tenantIds: string[];
    scopes: string[];
    note: string | null;
    revokedAt: string | null;
    createdAt: string;
  }>;
  activeSessions: AdminUserSessionSummary[];
  devices: AdminUserDeviceSummary[];
};

export type AdminPasswordSetupLinkResult = {
  userId: string;
  displayName: string;
  purpose: "migration_setup" | "admin_reset";
  setupUrl: string;
  expiresAt: string;
};

export type AdminTenantCatalogItem = {
  tenantId: string;
  displayName: string | null;
  status: string | null;
  ready: boolean | null;
};

export type AdminTenantCatalogResponse = {
  source: "reply-authority" | "fallback";
  tenants: AdminTenantCatalogItem[];
  warning: string | null;
};
