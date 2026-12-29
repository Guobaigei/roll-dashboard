import type { NextRequest } from "next/server";

import { UpdateAccessRequestStatusSchema } from "@/lib/access-requests/schemas";
import { requireAdminRequest } from "@/lib/auth/admin-request";
import { parseJsonBody } from "@/lib/auth/request-auth";
import { getAdminAccessRequestById, updateAccessRequestStatus } from "@/lib/db/access-requests";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    await requireAdminRequest(request);
    const { id } = await context.params;
    const accessRequest = await getAdminAccessRequestById(id);
    return jsonOk({ request: accessRequest }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const admin = await requireAdminRequest(request, {
      requireSameOriginForCookie: true,
    });
    const { id } = await context.params;
    const body = UpdateAccessRequestStatusSchema.parse(await parseJsonBody(request));
    const updated = await updateAccessRequestStatus({
      requestId: id,
      actorUserId: admin.id,
      status: body.status,
      reviewNote: body.reviewNote,
    });

    return jsonOk({ request: updated }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
