import type { NextRequest } from "next/server";

import { requireAdminRequest } from "@/lib/auth/admin-request";
import { listAdminDevices } from "@/lib/db/admin-devices";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    await requireAdminRequest(request);
    const params = request.nextUrl.searchParams;
    const status = params.get("status")?.trim() || undefined;
    const q = params.get("q")?.trim() || undefined;

    const devices = await listAdminDevices({ status, q });
    return jsonOk({ devices }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
