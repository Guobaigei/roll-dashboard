import type { NextRequest } from "next/server";

import { IssueAccessRequestInvitationSchema } from "@/lib/access-requests/schemas";
import { requireAdminRequest } from "@/lib/auth/admin-request";
import { parseJsonBody } from "@/lib/auth/request-auth";
import { issueInvitationForAccessRequest } from "@/lib/db/access-requests";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const admin = await requireAdminRequest(request, {
      requireSameOriginForCookie: true,
    });
    const { id } = await context.params;
    const body = IssueAccessRequestInvitationSchema.parse(await parseJsonBody(request));

    const result = await issueInvitationForAccessRequest({
      requestId: id,
      actorUserId: admin.id,
      role: body.role,
      bindPhone: body.bindPhone,
      maxUses: body.maxUses,
      expiresInDays: body.expiresInDays,
      note: body.note,
    });

    return jsonOk(result, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
