import type { AccessibleTenant } from "@/lib/operator/access-types";

type TenantSection =
  | "reply-policy"
  | "brand-sync"
  | "brand-sync-runs"
  | "reply-policy/validate-patch";

function tenantUrl(tenantId: string, tokenId: string, section?: TenantSection) {
  const path = `/operator/tenants/${encodeURIComponent(tenantId)}`;
  return `${path}${section ? `/${section}` : ""}?${new URLSearchParams({ tokenId })}`;
}

export function tenantPageUrl(tenantId: string, tokenId: string, section?: "reply-policy") {
  return tenantUrl(tenantId, tokenId, section);
}

export function tenantApiUrl(tenantId: string, tokenId: string, section?: TenantSection) {
  return `/api${tenantUrl(tenantId, tokenId, section)}`;
}

export function legacyTenantTarget(
  grants: AccessibleTenant[],
  tenantId: string,
  section?: "reply-policy",
) {
  const matches = grants.filter((grant) => grant.tenantId === tenantId);
  if (!matches.length) {
    return { message: `暂时无法访问租户「${tenantId}」，请检查客户端令牌。` };
  }
  if (section === "reply-policy" && !matches.some((grant) => grant.access.canReadReplyPolicy)) {
    return { message: `租户「${tenantId}」的授权来源均缺少策略读取权限，无法打开策略配置。` };
  }
  if (matches.length > 1) {
    return { message: `请在下方选择租户「${tenantId}」对应的授权来源，再进入所需页面。` };
  }
  return { href: tenantPageUrl(tenantId, matches[0].source.tokenId, section) };
}
