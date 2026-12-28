import type { NextRequest } from "next/server";

import { authenticateRequest, parseJsonBody } from "@/lib/auth/request-auth";
import {
  getConsoleTenantReplyPolicy,
  patchConsoleTenantReplyPolicy,
} from "@/lib/console/tenant-access";
import { handleRouteError, jsonOk } from "@/lib/http/responses";
import { PatchReplyPolicySchema } from "@/lib/operator/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    tenantId: string;
  }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await authenticateRequest(request);
    const { tenantId } = await context.params;
    const result = await getConsoleTenantReplyPolicy(user.id, tenantId);
    return jsonOk(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await authenticateRequest(request, {
      requireSameOriginForCookie: true,
    });
    const { tenantId } = await context.params;
    const body = PatchReplyPolicySchema.parse(await parseJsonBody(request));
    const result = await patchConsoleTenantReplyPolicy(user.id, tenantId, body);
    return jsonOk(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
