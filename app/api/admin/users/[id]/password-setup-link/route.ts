import type { NextRequest } from "next/server";
import { z } from "zod";

import { requireAdminRequest } from "@/lib/auth/admin-request";
import { parseOptionalJsonBody } from "@/lib/auth/request-auth";
import { createAdminPasswordSetupLink } from "@/lib/db/admin-users";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CreateSetupLinkSchema = z
  .object({
    expiresInDays: z.number().int().min(1).max(30).optional(),
  })
  .strict();

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    await requireAdminRequest(request, {
      requireSameOriginForCookie: true,
    });
    const { id } = await context.params;
    const body = CreateSetupLinkSchema.parse(await parseOptionalJsonBody(request));
    const result = await createAdminPasswordSetupLink({
      targetUserId: id,
      expiresInDays: body.expiresInDays,
    });
    return jsonOk(result, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
