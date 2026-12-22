import type { NextRequest } from "next/server";

import { authenticateRequest, parseJsonBody } from "@/lib/auth/request-auth";
import {
  renameCompanionWorkspaceForUser,
  revokeCompanionWorkspaceForUser,
} from "@/lib/db/companion-workspaces";
import { handleRouteError, jsonOk } from "@/lib/http/responses";
import { UpdateCompanionWorkspaceSchema, WorkspaceIdParamSchema } from "@/lib/relay/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ workspaceId: string }>;
};

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await authenticateRequest(request, {
      requireSameOriginForCookie: true,
    });
    const { workspaceId: rawWorkspaceId } = await context.params;
    const workspaceId = WorkspaceIdParamSchema.parse(rawWorkspaceId);
    const body = UpdateCompanionWorkspaceSchema.parse(await parseJsonBody(request));

    const workspace = await renameCompanionWorkspaceForUser({
      userId: user.id,
      workspaceId,
      deviceName: body.deviceName,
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

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await authenticateRequest(request, {
      requireSameOriginForCookie: true,
    });
    const { workspaceId: rawWorkspaceId } = await context.params;
    const workspaceId = WorkspaceIdParamSchema.parse(rawWorkspaceId);

    const workspace = await revokeCompanionWorkspaceForUser({
      userId: user.id,
      workspaceId,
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
