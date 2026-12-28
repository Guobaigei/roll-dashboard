import type { NextRequest } from "next/server";

import { authenticateRequest } from "@/lib/auth/request-auth";
import { syncConsoleTenantBrandConfig } from "@/lib/console/tenant-access";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    tenantId: string;
  }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await authenticateRequest(request, {
      requireSameOriginForCookie: true,
    });
    const { tenantId } = await context.params;
    const result = await syncConsoleTenantBrandConfig(user.id, tenantId);
    return jsonOk(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
