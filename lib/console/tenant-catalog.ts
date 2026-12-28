import "server-only";

import type { AdminTenantCatalogItem, AdminTenantCatalogResponse } from "@/lib/console/admin-types";
import { prisma } from "@/lib/db/prisma";
import { listClientTenants } from "@/lib/reply-authority/client";

async function listFallbackTenantsFromGrants(): Promise<AdminTenantCatalogItem[]> {
  const rows = await prisma.userReplyAuthorityGrant.findMany({
    select: { tenantIds: true },
    take: 500,
  });

  const seen = new Set<string>();
  for (const row of rows) {
    for (const rawId of row.tenantIds) {
      const id = rawId.trim();
      if (id) seen.add(id);
    }
  }

  return [...seen]
    .sort((left, right) => left.localeCompare(right))
    .map((tenantId) => ({
      tenantId,
      displayName: null,
      status: null,
      ready: null,
    }));
}

export async function getAdminTenantCatalog(): Promise<AdminTenantCatalogResponse> {
  const adminToken = process.env.REPLY_AUTHORITY_ADMIN_TOKEN?.trim();

  if (!adminToken) {
    const fallbackTenants = await listFallbackTenantsFromGrants();
    return {
      source: "fallback",
      tenants: fallbackTenants,
      warning:
        "未配置 REPLY_AUTHORITY_ADMIN_TOKEN，当前展示历史授权租户建议，可直接在输入框输入新 tenantId 后回车添加。",
    };
  }

  try {
    const { tenants } = await listClientTenants(adminToken);
    const deduped = new Map<string, AdminTenantCatalogItem>();
    for (const tenant of tenants) {
      if (!deduped.has(tenant.tenantId)) {
        deduped.set(tenant.tenantId, {
          tenantId: tenant.tenantId,
          displayName: tenant.displayName ?? null,
          status: tenant.status ?? null,
          ready: typeof tenant.ready === "boolean" ? tenant.ready : null,
        });
      }
    }

    return {
      source: "reply-authority",
      tenants: [...deduped.values()].sort((left, right) =>
        left.tenantId.localeCompare(right.tenantId),
      ),
      warning: null,
    };
  } catch {
    const fallbackTenants = await listFallbackTenantsFromGrants();
    return {
      source: "fallback",
      tenants: fallbackTenants,
      warning:
        "暂时无法从 Reply Authority 拉取全量租户目录，已降级为历史授权租户建议，仍可手动输入 tenantId。",
    };
  }
}
