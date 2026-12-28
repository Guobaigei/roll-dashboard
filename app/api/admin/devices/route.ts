import type { NextRequest } from "next/server";
import { z } from "zod";

import { requireAdminRequest } from "@/lib/auth/admin-request";
import { COMPANION_DEVICE_STATUSES, listAdminDevices } from "@/lib/db/admin-devices";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DeviceStatusFilterSchema = z.enum(COMPANION_DEVICE_STATUSES);

export async function GET(request: NextRequest) {
  try {
    await requireAdminRequest(request);
    const params = request.nextUrl.searchParams;
    const rawStatus = params.get("status")?.trim();
    const status =
      rawStatus && rawStatus !== "all" ? DeviceStatusFilterSchema.parse(rawStatus) : undefined;
    const q = params.get("q")?.trim() || undefined;

    const devices = await listAdminDevices({ status, q });
    return jsonOk({ devices }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
