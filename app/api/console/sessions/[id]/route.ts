import type { NextRequest } from "next/server";

import { authenticateRequest } from "@/lib/auth/request-auth";
import { clearSessionCookie } from "@/lib/auth/session";
import { revokeUserAuthSessionFamily } from "@/lib/db/auth-sessions";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { user, sessionId, authMethod } = await authenticateRequest(request, {
      requireSameOriginForCookie: true,
    });
    const { id } = await context.params;
    const result = await revokeUserAuthSessionFamily(user.id, id);
    if (authMethod === "cookie" && id === sessionId) {
      await clearSessionCookie();
    }
    return jsonOk(
      { ok: true, revokedCount: result.revokedCount },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
