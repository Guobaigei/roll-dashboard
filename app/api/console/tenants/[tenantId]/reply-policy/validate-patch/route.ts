import type { NextRequest } from "next/server";

import { authenticateRequest, parseJsonBody } from "@/lib/auth/request-auth";
import { validateConsoleTenantReplyPolicyPatch } from "@/lib/console/tenant-access";
import { handleRouteError, jsonOk } from "@/lib/http/responses";
import { ValidateReplyPolicyPatchSchema } from "@/lib/operator/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    tenantId: string;
  }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await authenticateRequest(request, {
      requireSameOriginForCookie: true,
    });
    const { tenantId } = await context.params;
    const body = ValidateReplyPolicyPatchSchema.parse(await parseJsonBody(request));
    const result = await validateConsoleTenantReplyPolicyPatch(user.id, tenantId, body);
    return jsonOk(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
