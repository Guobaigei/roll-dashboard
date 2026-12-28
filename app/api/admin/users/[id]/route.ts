import type { NextRequest } from "next/server";
import { z } from "zod";

import { requireAdminRequest } from "@/lib/auth/admin-request";
import { ROLL_USER_ROLES, ROLL_USER_STATUSES } from "@/lib/auth/identifier";
import { parseJsonBody } from "@/lib/auth/request-auth";
import { getAdminUserDetail, updateAdminUser } from "@/lib/db/admin-users";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UpdateAdminUserSchema = z
  .object({
    role: z.enum(ROLL_USER_ROLES).optional(),
    status: z.enum(ROLL_USER_STATUSES).optional(),
  })
  .strict();

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    await requireAdminRequest(request);
    const { id } = await context.params;
    const detail = await getAdminUserDetail(id);
    return jsonOk(detail, { headers: { "Cache-Control": "no-store" } });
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
    const body = UpdateAdminUserSchema.parse(await parseJsonBody(request));
    const result = await updateAdminUser({
      actorUserId: admin.id,
      targetUserId: id,
      role: body.role,
      status: body.status,
    });
    return jsonOk(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
