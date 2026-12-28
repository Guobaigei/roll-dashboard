import type { NextRequest } from "next/server";

import { authenticateRequest } from "@/lib/auth/request-auth";
import { listUserActiveAuthSessions } from "@/lib/db/auth-sessions";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { user, sessionId } = await authenticateRequest(request);
    const sessions = await listUserActiveAuthSessions(user.id, sessionId);
    return jsonOk({ sessions }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
