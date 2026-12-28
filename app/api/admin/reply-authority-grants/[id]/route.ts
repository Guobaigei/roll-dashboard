import type { NextRequest } from "next/server";

import { requireAdminRequest } from "@/lib/auth/admin-request";
import { GrantIdParamSchema } from "@/lib/auth/reply-authority-exchange";
import { revokeReplyAuthorityGrant } from "@/lib/db/reply-authority-grants";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    await requireAdminRequest(request, {
      requireSameOriginForCookie: true,
    });

    const { id: rawId } = await context.params;
    const id = GrantIdParamSchema.parse(rawId);
    const grant = await revokeReplyAuthorityGrant(id);

    return jsonOk(
      { grant },
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
