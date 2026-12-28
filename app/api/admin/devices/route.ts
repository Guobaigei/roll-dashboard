import type { NextRequest } from "next/server";
import { z } from "zod";

import { requireAdminRequest } from "@/lib/auth/admin-request";
import {
  COMPANION_DEVICE_STATUSES,
  listAdminDevices,
  listAdminDevicesPage,
} from "@/lib/db/admin-devices";
import { hasPaginationQuery, parsePaginationParams } from "@/lib/http/pagination";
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

    if (hasPaginationQuery(params)) {
      const { page, pageSize } = parsePaginationParams(params);
      const result = await listAdminDevicesPage({ status, q, page, pageSize });
      return jsonOk(result, { headers: { "Cache-Control": "no-store" } });
    }

    const devices = await listAdminDevices({ status, q });
    return jsonOk({ devices }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
