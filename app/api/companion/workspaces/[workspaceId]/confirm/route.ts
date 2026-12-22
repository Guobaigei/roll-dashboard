import type { NextRequest } from "next/server";

import { authenticateRequest, parseJsonBody } from "@/lib/auth/request-auth";
import { confirmCompanionWorkspaceForUser } from "@/lib/db/companion-workspaces";
import { handleRouteError, jsonOk } from "@/lib/http/responses";
import { ConfirmCompanionWorkspaceSchema, WorkspaceIdParamSchema } from "@/lib/relay/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ workspaceId: string }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await authenticateRequest(request, {
      requireSameOriginForCookie: true,
    });
    const { workspaceId: rawWorkspaceId } = await context.params;
    const workspaceId = WorkspaceIdParamSchema.parse(rawWorkspaceId);
    const body = ConfirmCompanionWorkspaceSchema.parse(await parseJsonBody(request));

    const workspace = await confirmCompanionWorkspaceForUser({
      userId: user.id,
      workspaceId,
      deviceId: body.deviceId,
      deviceName: body.deviceName,
      workspacePath: body.workspacePath,
      platform: body.platform,
    });

    return jsonOk(
      { workspace },
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
