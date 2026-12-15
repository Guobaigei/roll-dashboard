import "server-only";

import {
  POLICY_READ,
  POLICY_VALIDATE,
  POLICY_WRITE,
  SYNC_READ,
  SYNC_WRITE,
  TENANT_WRITE,
} from "@/lib/operator/access-rules";
import { authorizeTenant } from "@/lib/operator/client-access";
import {
  getClientTenant,
  getClientTenantReplyPolicy,
  listClientTenantBrandSyncRuns,
  patchClientTenant,
  patchClientTenantReplyPolicy,
  syncClientTenantBrandConfig,
  validateClientTenantReplyPolicyPatch,
} from "@/lib/reply-authority/client";
import type {
  ReplyPolicyPatchInput,
  ReplyPolicyValidatePatchInput,
  TenantPatchInput,
} from "@/lib/reply-authority/types";

type TenantAccess = Awaited<ReturnType<typeof authorizeTenant>>;

function tenantPermissions({ context, source }: TenantAccess) {
  return {
    tokenSource: source,
    canWrite: context.scopes.includes(TENANT_WRITE),
    canSyncBrand: context.scopes.includes(SYNC_WRITE),
  };
}

export async function getAccessibleTenantDetail(userId: string, tenantId: string, tokenId: string) {
  const access = await authorizeTenant(userId, tenantId, tokenId);
  const tenant = await getClientTenant(access.clientToken, tenantId);
  return { tenant, ...tenantPermissions(access) };
}

export async function patchAccessibleTenant(
  userId: string,
  tenantId: string,
  tokenId: string,
  patch: TenantPatchInput,
) {
  const access = await authorizeTenant(userId, tenantId, tokenId, TENANT_WRITE);
  const tenant = await patchClientTenant(access.clientToken, tenantId, patch);
  return { tenant, ...tenantPermissions(access) };
}

export async function syncAccessibleTenantBrandConfig(
  userId: string,
  tenantId: string,
  tokenId: string,
) {
  const access = await authorizeTenant(userId, tenantId, tokenId, SYNC_WRITE);
  const run = await syncClientTenantBrandConfig(access.clientToken, tenantId);
  const tenant = await getClientTenant(access.clientToken, tenantId);
  return { run, tenant, ...tenantPermissions(access) };
}

export async function listAccessibleTenantBrandSyncRuns(
  userId: string,
  tenantId: string,
  tokenId: string,
) {
  const access = await authorizeTenant(userId, tenantId, tokenId, SYNC_READ);
  const { runs } = await listClientTenantBrandSyncRuns(access.clientToken, tenantId);
  return { runs, tokenSource: access.source };
}

function policyPermissions({ context, source }: TenantAccess) {
  return {
    tokenSource: source,
    canWrite: context.scopes.includes(POLICY_WRITE),
    canValidate: context.scopes.includes(POLICY_VALIDATE),
  };
}

export async function getAccessibleTenantReplyPolicy(
  userId: string,
  tenantId: string,
  tokenId: string,
) {
  const access = await authorizeTenant(userId, tenantId, tokenId, POLICY_READ);
  const [tenant, policy] = await Promise.all([
    getClientTenant(access.clientToken, tenantId),
    getClientTenantReplyPolicy(access.clientToken, tenantId),
  ]);
  return { tenant, ...policy, ...policyPermissions(access) };
}

export async function validateAccessibleTenantReplyPolicyPatch(
  userId: string,
  tenantId: string,
  tokenId: string,
  patch: ReplyPolicyValidatePatchInput,
) {
  const access = await authorizeTenant(userId, tenantId, tokenId, POLICY_VALIDATE);
  return validateClientTenantReplyPolicyPatch(access.clientToken, tenantId, patch);
}

export async function patchAccessibleTenantReplyPolicy(
  userId: string,
  tenantId: string,
  tokenId: string,
  patch: ReplyPolicyPatchInput,
) {
  const access = await authorizeTenant(userId, tenantId, tokenId, POLICY_WRITE);
  const tenant = await getClientTenant(access.clientToken, tenantId);
  const policy = await patchClientTenantReplyPolicy(access.clientToken, tenantId, patch);
  return { tenant, ...policy, ...policyPermissions(access) };
}
