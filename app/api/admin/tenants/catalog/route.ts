import type { NextRequest } from "next/server";

import { requireAdminRequest } from "@/lib/auth/admin-request";
import { getAdminTenantCatalog } from "@/lib/console/tenant-catalog";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    await requireAdminRequest(request);
    const catalog = await getAdminTenantCatalog();
    return jsonOk(catalog, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
