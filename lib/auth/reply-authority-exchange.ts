import { z } from "zod";

export const REPLY_AUTHORITY_AUDIENCE = "reply-authority" as const;
export const REPLY_AUTHORITY_TOKEN_TTL_SECONDS = 10 * 60;
export const REPLY_AUTHORITY_CLIENT_ID_PREFIX = "roll-user:";

export const REPLY_AUTHORITY_AUTH_SCOPES = [
  "tenant-config:read",
  "tenant-config:write",
  "brand-config:read",
  "brand-sync:read",
  "brand-sync:write",
  "reply-policy:read",
  "reply-policy:write",
  "reply-policy:validate",
  "reply-policy:preview",
  "reply-policy:judge",
  "reply-feedback:write",
] as const;

export type ReplyAuthorityAuthScope = (typeof REPLY_AUTHORITY_AUTH_SCOPES)[number];

export const TENANT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export const ReplyAuthorityTenantIdSchema = z
  .string()
  .trim()
  .regex(TENANT_ID_PATTERN, "tenantId 只能包含字母、数字、下划线或连字符，且长度不超过 64");

export const ReplyAuthorityScopeSchema = z.enum(REPLY_AUTHORITY_AUTH_SCOPES);

export const GrantIdParamSchema = z.string().uuid("无效的授权 ID");

export const TokenExchangeBodySchema = z.object({
  audience: z.literal(REPLY_AUTHORITY_AUDIENCE),
  tenantIds: z
    .array(ReplyAuthorityTenantIdSchema)
    .min(1, "tenantIds 至少需要包含一个租户")
    .max(100)
    .optional(),
  scopes: z.array(ReplyAuthorityScopeSchema).max(REPLY_AUTHORITY_AUTH_SCOPES.length).optional(),
});

export const CreateReplyAuthorityGrantSchema = z.object({
  userId: z.string().uuid("无效的用户 ID"),
  tenantIds: z
    .array(ReplyAuthorityTenantIdSchema)
    .min(1, "至少需要授予一个租户")
    .max(100)
    .transform((items) => [...new Set(items)]),
  scopes: z
    .array(ReplyAuthorityScopeSchema)
    .max(REPLY_AUTHORITY_AUTH_SCOPES.length)
    .default([])
    .transform((items) => [...new Set(items)]),
  note: z
    .string()
    .trim()
    .max(255)
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
});

export type EffectiveReplyAuthorityGrant = {
  tenantIds: string[];
  scopes: ReplyAuthorityAuthScope[];
};

const VALID_SCOPE_SET = new Set<string>(REPLY_AUTHORITY_AUTH_SCOPES);

export function formatReplyAuthorityClientId(userId: string): string {
  return `${REPLY_AUTHORITY_CLIENT_ID_PREFIX}${userId}`;
}

export function mergeEffectiveReplyAuthorityGrants(
  grants: ReadonlyArray<{
    tenantIds: readonly string[];
    scopes: readonly string[];
    revokedAt?: Date | null;
  }>,
): EffectiveReplyAuthorityGrant {
  const tenantSet = new Set<string>();
  const scopeSet = new Set<ReplyAuthorityAuthScope>();

  for (const grant of grants) {
    if (grant.revokedAt) {
      continue;
    }
    for (const rawTenant of grant.tenantIds) {
      const tenant = rawTenant.trim();
      if (TENANT_ID_PATTERN.test(tenant)) {
        tenantSet.add(tenant);
      }
    }
    for (const rawScope of grant.scopes) {
      if (VALID_SCOPE_SET.has(rawScope)) {
        scopeSet.add(rawScope as ReplyAuthorityAuthScope);
      }
    }
  }

  return {
    tenantIds: [...tenantSet].sort((a, b) => a.localeCompare(b)),
    scopes: [...scopeSet].sort((a, b) => a.localeCompare(b)),
  };
}

export type NarrowGrantResult =
  | { ok: true; tenantIds: string[]; scopes: ReplyAuthorityAuthScope[] }
  | { ok: false; code: "TENANT_NOT_GRANTED" | "SCOPE_NOT_GRANTED"; disallowed: string[] };

export function narrowReplyAuthorityGrant(
  effective: EffectiveReplyAuthorityGrant,
  requested: {
    tenantIds?: readonly string[];
    scopes?: readonly ReplyAuthorityAuthScope[];
  },
): NarrowGrantResult {
  const allowedTenants = new Set(effective.tenantIds);
  const allowedScopes = new Set<ReplyAuthorityAuthScope>(effective.scopes);

  let tenantIds = effective.tenantIds;
  if (requested.tenantIds !== undefined) {
    const uniqueRequested = [...new Set(requested.tenantIds)];
    const disallowed = uniqueRequested.filter((id) => !allowedTenants.has(id));
    if (disallowed.length > 0) {
      return { ok: false, code: "TENANT_NOT_GRANTED", disallowed };
    }
    tenantIds = uniqueRequested;
  }

  let scopes = effective.scopes;
  if (requested.scopes !== undefined) {
    const uniqueRequested = [...new Set(requested.scopes)];
    const disallowed = uniqueRequested.filter((scope) => !allowedScopes.has(scope));
    if (disallowed.length > 0) {
      return { ok: false, code: "SCOPE_NOT_GRANTED", disallowed };
    }
    scopes = uniqueRequested;
  }

  return { ok: true, tenantIds, scopes };
}
