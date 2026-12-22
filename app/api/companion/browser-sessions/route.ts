import type { NextRequest } from "next/server";

import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { authenticateRequest, parseJsonBody } from "@/lib/auth/request-auth";
import { createBrowserSessionForUser } from "@/lib/db/companion-workspaces";
import { handleRouteError, jsonOk } from "@/lib/http/responses";
import { CreateBrowserSessionSchema } from "@/lib/relay/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const { user } = await authenticateRequest(request, {
      requireSameOriginForCookie: true,
    });

    enforceRateLimit({
      key: `companion-browser-session:${user.id}`,
      limit: 30,
      windowMs: 60_000,
      message: "创建远程会话过于频繁，请稍后再试",
    });

    const body = CreateBrowserSessionSchema.parse(await parseJsonBody(request));
    const session = await createBrowserSessionForUser({
      userId: user.id,
      workspaceId: body.workspaceId,
      supportedRelayProtocolVersions: body.supportedRelayProtocolVersions,
    });

    return jsonOk(session, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
