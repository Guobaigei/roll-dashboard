import type { NextRequest } from "next/server";

import { requireCurrentUser } from "@/lib/auth/current-user";
import { handleRouteError, jsonOk } from "@/lib/http/responses";
import { getAccessibleTenantDetail, patchAccessibleTenant } from "@/lib/operator/access";
import { requestTokenId } from "@/lib/operator/request-token-id";
import { UpdateTenantConfigSchema } from "@/lib/operator/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    tenantId: string;
  }>;
};

export async function GET(request: Request, context: RouteContext) {
  try {
    const user = await requireCurrentUser();
    const { tenantId } = await context.params;
    const result = await getAccessibleTenantDetail(user.id, tenantId, requestTokenId(request));

    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const user = await requireCurrentUser();
    const { tenantId } = await context.params;
    const body = UpdateTenantConfigSchema.parse(await request.json());
    const result = await patchAccessibleTenant(user.id, tenantId, requestTokenId(request), body);

    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
