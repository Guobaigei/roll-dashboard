import type { NextRequest } from "next/server";

import { authenticateRequest } from "@/lib/auth/request-auth";
import { listConsoleTenantBrandSyncRuns } from "@/lib/console/tenant-access";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    tenantId: string;
  }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await authenticateRequest(request);
    const { tenantId } = await context.params;
    const result = await listConsoleTenantBrandSyncRuns(user.id, tenantId);
    return jsonOk(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
