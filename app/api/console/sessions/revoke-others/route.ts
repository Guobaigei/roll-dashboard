import type { NextRequest } from "next/server";

import { authenticateRequest } from "@/lib/auth/request-auth";
import { revokeOtherUserAuthSessions } from "@/lib/db/auth-sessions";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const { user, sessionId } = await authenticateRequest(request, {
      requireSameOriginForCookie: true,
    });
    const result = await revokeOtherUserAuthSessions(user.id, sessionId);
    return jsonOk(
      { ok: true, revokedCount: result.revokedCount },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
