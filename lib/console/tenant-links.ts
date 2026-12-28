export type ConsoleTenantSection =
  | "reply-policy"
  | "brand-sync"
  | "brand-sync-runs"
  | "reply-policy/validate-patch";

export function consoleTenantPageUrl(tenantId: string, section?: "reply-policy") {
  const base = `/console/tenants/${encodeURIComponent(tenantId)}`;
  return section ? `${base}/${section}` : base;
}

export function consoleTenantApiUrl(tenantId: string, section?: ConsoleTenantSection) {
  const base = `/api/console/tenants/${encodeURIComponent(tenantId)}`;
  return section ? `${base}/${section}` : base;
}
