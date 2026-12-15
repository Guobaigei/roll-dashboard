import { ForbiddenError } from "@/lib/http/errors";
import type { AccessibleTenant, TokenSource } from "@/lib/operator/access-types";
import type { AuthContext, Tenant } from "@/lib/reply-authority/types";

export const TENANT_READ = "tenant-config:read";
export const TENANT_WRITE = "tenant-config:write";
export const SYNC_READ = "brand-sync:read";
export const SYNC_WRITE = "brand-sync:write";
export const POLICY_READ = "reply-policy:read";
export const POLICY_WRITE = "reply-policy:write";
export const POLICY_VALIDATE = "reply-policy:validate";

export type ClientContext = AuthContext & { role: "client"; tenantIds: string[] };

export function requireScope(context: ClientContext, scope: string) {
  if (!context.scopes.includes(scope)) {
    throw new ForbiddenError(`当前客户端令牌缺少 ${scope} 权限`);
  }
}

// Deduplicate only within this token. Separate tokens must never share permissions.
export function tenantGrants(context: ClientContext, source: TokenSource, tenants: Tenant[]) {
  const allowedIds = new Set(context.tenantIds);
  const grants: AccessibleTenant[] = [];
  for (const tenant of tenants) {
    if (!allowedIds.delete(tenant.tenantId)) continue;
    grants.push({
      ...tenant,
      source,
      access: {
        canWrite: context.scopes.includes(TENANT_WRITE),
        canReadBrandSync: context.scopes.includes(SYNC_READ),
        canReadReplyPolicy: context.scopes.includes(POLICY_READ),
        canWriteReplyPolicy: context.scopes.includes(POLICY_WRITE),
        canValidateReplyPolicy: context.scopes.includes(POLICY_VALIDATE),
      },
    });
  }
  return grants;
}
