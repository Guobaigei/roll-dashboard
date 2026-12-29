import type { NextRequest } from "next/server";
import { z } from "zod";

import { ACCESS_REQUEST_STATUSES } from "@/lib/access-requests/schemas";
import { requireAdminRequest } from "@/lib/auth/admin-request";
import { listAdminAccessRequestsPage } from "@/lib/db/access-requests";
import { parsePaginationParams } from "@/lib/http/pagination";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const StatusQuerySchema = z.enum(["all", ...ACCESS_REQUEST_STATUSES]);

export async function GET(request: NextRequest) {
  try {
    await requireAdminRequest(request);
    const params = request.nextUrl.searchParams;
    const rawStatus = params.get("status")?.trim();
    const status = rawStatus ? StatusQuerySchema.parse(rawStatus) : "all";
    const q = params.get("q")?.trim() || undefined;
    const { page, pageSize } = parsePaginationParams(params);

    const result = await listAdminAccessRequestsPage({ status, q, page, pageSize });
    return jsonOk(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
