import "server-only";

import { signReplyAuthorityToken } from "@/lib/auth/jwt";
import {
  type EffectiveReplyAuthorityGrant,
  type ReplyAuthorityAuthScope,
  ReplyAuthorityTenantIdSchema,
} from "@/lib/auth/reply-authority-exchange";
import type {
  ConsoleAccessibleTenant,
  ConsoleBrandSyncResponse,
  ConsoleTenantAccessFlags,
  ConsoleTenantDetailResponse,
  ConsoleTenantListResponse,
  ConsoleTenantReplyPolicyResponse,
} from "@/lib/console/tenant-types";
import { getEffectiveReplyAuthorityGrantForUser } from "@/lib/db/reply-authority-grants";
import { AppError, ForbiddenError } from "@/lib/http/errors";
import {
  getClientTenant,
  getClientTenantReplyPolicy,
  listClientTenantBrandSyncRuns,
  listClientTenants,
  patchClientTenant,
  patchClientTenantReplyPolicy,
  syncClientTenantBrandConfig,
  validateClientTenantReplyPolicyPatch,
} from "@/lib/reply-authority/client";
import type {
  BrandSyncRunsResponse,
  ReplyPolicyPatchInput,
  ReplyPolicyValidatePatchInput,
  ReplyPolicyValidatePatchResponse,
  Tenant,
  TenantPatchInput,
} from "@/lib/reply-authority/types";

const TENANT_READ: ReplyAuthorityAuthScope = "tenant-config:read";
const TENANT_WRITE: ReplyAuthorityAuthScope = "tenant-config:write";
const SYNC_READ: ReplyAuthorityAuthScope = "brand-sync:read";
const SYNC_WRITE: ReplyAuthorityAuthScope = "brand-sync:write";
const POLICY_READ: ReplyAuthorityAuthScope = "reply-policy:read";
const POLICY_WRITE: ReplyAuthorityAuthScope = "reply-policy:write";
const POLICY_VALIDATE: ReplyAuthorityAuthScope = "reply-policy:validate";

export function buildTenantAccessFlags(
  scopes: readonly ReplyAuthorityAuthScope[],
): ConsoleTenantAccessFlags {
  return {
    canWrite: scopes.includes(TENANT_WRITE),
    canSyncBrand: scopes.includes(SYNC_WRITE),
    canReadBrandSync: scopes.includes(SYNC_READ),
    canReadReplyPolicy: scopes.includes(POLICY_READ),
    canWriteReplyPolicy: scopes.includes(POLICY_WRITE),
    canValidateReplyPolicy: scopes.includes(POLICY_VALIDATE),
  };
}

function parseTenantId(rawTenantId: string): string {
  const parsed = ReplyAuthorityTenantIdSchema.safeParse(rawTenantId);
  if (!parsed.success) {
    throw new AppError(400, "INVALID_TENANT_ID", "无效的租户 ID");
  }
  return parsed.data;
}

function requireGrantScope(grant: EffectiveReplyAuthorityGrant, scope: ReplyAuthorityAuthScope) {
  if (!grant.scopes.includes(scope)) {
    throw new ForbiddenError(`当前账号缺少 ${scope} 权限`);
  }
}

export function buildAccessibleTenantList(
  grant: EffectiveReplyAuthorityGrant,
  upstreamTenants: readonly Tenant[],
): {
  tenants: ConsoleAccessibleTenant[];
  unavailableTenantIds: string[];
} {
  const access = buildTenantAccessFlags(grant.scopes);
  const allowedIds = new Set(grant.tenantIds);
  const seen = new Set<string>();
  const tenants: ConsoleAccessibleTenant[] = [];

  for (const tenant of upstreamTenants) {
    if (!allowedIds.has(tenant.tenantId) || seen.has(tenant.tenantId)) {
      continue;
    }
    seen.add(tenant.tenantId);
    tenants.push({ ...tenant, access });
  }

  tenants.sort((left, right) => left.tenantId.localeCompare(right.tenantId));
  const unavailableTenantIds = grant.tenantIds.filter((id) => !seen.has(id));

  return { tenants, unavailableTenantIds };
}

async function authorizeTenant(
  userId: string,
  rawTenantId: string,
  requiredScope?: ReplyAuthorityAuthScope,
) {
  const tenantId = parseTenantId(rawTenantId);
  const grant = await getEffectiveReplyAuthorityGrantForUser(userId);

  if (!grant.tenantIds.includes(tenantId)) {
    throw new ForbiddenError("当前账号无权访问该租户");
  }

  requireGrantScope(grant, TENANT_READ);
  if (requiredScope) {
    requireGrantScope(grant, requiredScope);
  }

  const requiredScopes = new Set<ReplyAuthorityAuthScope>([TENANT_READ]);
  if (requiredScope) {
    requiredScopes.add(requiredScope);
  }

  const { token } = await signReplyAuthorityToken({
    userId,
    tenantIds: [tenantId],
    scopes: [...requiredScopes],
  });

  return {
    tenantId,
    token,
    access: buildTenantAccessFlags(grant.scopes),
  };
}

export async function userHasGrantedTenants(userId: string): Promise<boolean> {
  const grant = await getEffectiveReplyAuthorityGrantForUser(userId);
  return grant.tenantIds.length > 0;
}

export async function getConsoleAccessibleTenants(
  userId: string,
): Promise<ConsoleTenantListResponse> {
  const grant = await getEffectiveReplyAuthorityGrantForUser(userId);

  if (grant.tenantIds.length === 0) {
    return {
      tenants: [],
      grantedTenantCount: 0,
      effectiveScopes: grant.scopes,
      missingReadScope: false,
      unavailableTenantIds: [],
    };
  }

  if (!grant.scopes.includes(TENANT_READ)) {
    return {
      tenants: [],
      grantedTenantCount: grant.tenantIds.length,
      effectiveScopes: grant.scopes,
      missingReadScope: true,
      unavailableTenantIds: [],
    };
  }

  const { token } = await signReplyAuthorityToken({
    userId,
    tenantIds: grant.tenantIds,
    scopes: [TENANT_READ],
  });

  const { tenants: upstreamTenants } = await listClientTenants(token);
  const { tenants, unavailableTenantIds } = buildAccessibleTenantList(grant, upstreamTenants);

  return {
    tenants,
    grantedTenantCount: grant.tenantIds.length,
    effectiveScopes: grant.scopes,
    missingReadScope: false,
    unavailableTenantIds,
  };
}

export async function getConsoleTenantDetail(
  userId: string,
  rawTenantId: string,
): Promise<ConsoleTenantDetailResponse> {
  const { tenantId, token, access } = await authorizeTenant(userId, rawTenantId);
  const tenant = await getClientTenant(token, tenantId);
  return {
    tenant,
    access,
    canWrite: access.canWrite,
    canSyncBrand: access.canSyncBrand,
  };
}

export async function patchConsoleTenant(
  userId: string,
  rawTenantId: string,
  patch: TenantPatchInput,
): Promise<ConsoleTenantDetailResponse> {
  const { tenantId, token, access } = await authorizeTenant(userId, rawTenantId, TENANT_WRITE);
  const tenant = await patchClientTenant(token, tenantId, patch);
  return {
    tenant,
    access,
    canWrite: access.canWrite,
    canSyncBrand: access.canSyncBrand,
  };
}

export async function syncConsoleTenantBrandConfig(
  userId: string,
  rawTenantId: string,
): Promise<ConsoleBrandSyncResponse> {
  const { tenantId, token, access } = await authorizeTenant(userId, rawTenantId, SYNC_WRITE);
  const run = await syncClientTenantBrandConfig(token, tenantId);
  const tenant = await getClientTenant(token, tenantId);
  return {
    run,
    tenant,
    access,
    canWrite: access.canWrite,
    canSyncBrand: access.canSyncBrand,
  };
}

export async function listConsoleTenantBrandSyncRuns(
  userId: string,
  rawTenantId: string,
): Promise<BrandSyncRunsResponse> {
  const { tenantId, token } = await authorizeTenant(userId, rawTenantId, SYNC_READ);
  return listClientTenantBrandSyncRuns(token, tenantId);
}

export async function getConsoleTenantReplyPolicy(
  userId: string,
  rawTenantId: string,
): Promise<ConsoleTenantReplyPolicyResponse> {
  const { tenantId, token, access } = await authorizeTenant(userId, rawTenantId, POLICY_READ);
  const [tenant, policy] = await Promise.all([
    getClientTenant(token, tenantId),
    getClientTenantReplyPolicy(token, tenantId),
  ]);
  return {
    tenant,
    ...policy,
    access,
    canWrite: access.canWriteReplyPolicy,
    canValidate: access.canValidateReplyPolicy,
  };
}

export async function validateConsoleTenantReplyPolicyPatch(
  userId: string,
  rawTenantId: string,
  patch: ReplyPolicyValidatePatchInput,
): Promise<ReplyPolicyValidatePatchResponse> {
  const { tenantId, token } = await authorizeTenant(userId, rawTenantId, POLICY_VALIDATE);
  return validateClientTenantReplyPolicyPatch(token, tenantId, patch);
}

export async function patchConsoleTenantReplyPolicy(
  userId: string,
  rawTenantId: string,
  patch: ReplyPolicyPatchInput,
): Promise<ConsoleTenantReplyPolicyResponse> {
  const { tenantId, token, access } = await authorizeTenant(userId, rawTenantId, POLICY_WRITE);
  const policy = await patchClientTenantReplyPolicy(token, tenantId, patch);
  const tenant = await getClientTenant(token, tenantId);
  return {
    tenant,
    ...policy,
    access,
    canWrite: access.canWriteReplyPolicy,
    canValidate: access.canValidateReplyPolicy,
  };
}
