import type { NextRequest } from "next/server";

import { authenticateRequest } from "@/lib/auth/request-auth";
import { getConsoleAccessibleTenants } from "@/lib/console/tenant-access";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { user } = await authenticateRequest(request);
    const result = await getConsoleAccessibleTenants(user.id);
    return jsonOk(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
