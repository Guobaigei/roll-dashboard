import type { NextRequest } from "next/server";

import { GrantIdParamSchema } from "@/lib/auth/reply-authority-exchange";
import { authenticateRequest } from "@/lib/auth/request-auth";
import { revokeReplyAuthorityGrant } from "@/lib/db/reply-authority-grants";
import { ForbiddenError } from "@/lib/http/errors";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await authenticateRequest(request, {
      requireSameOriginForCookie: true,
    });
    if (user.role !== "admin") {
      throw new ForbiddenError("仅管理员可执行此操作");
    }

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
