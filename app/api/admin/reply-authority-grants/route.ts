import type { NextRequest } from "next/server";
import { z } from "zod";

import { requireAdminRequest } from "@/lib/auth/admin-request";
import { CreateReplyAuthorityGrantSchema } from "@/lib/auth/reply-authority-exchange";
import { parseJsonBody } from "@/lib/auth/request-auth";
import {
  createReplyAuthorityGrant,
  listReplyAuthorityGrantsWithUsers,
} from "@/lib/db/reply-authority-grants";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UserIdQuerySchema = z.string().uuid("无效的 userId 查询参数");

export async function GET(request: NextRequest) {
  try {
    await requireAdminRequest(request);
    const rawUserId = request.nextUrl.searchParams.get("userId");
    const userId = rawUserId ? UserIdQuerySchema.parse(rawUserId) : undefined;
    const includeRevoked = request.nextUrl.searchParams.get("includeRevoked") === "true";

    const grants = await listReplyAuthorityGrantsWithUsers({ userId, includeRevoked });
    return jsonOk(
      { grants },
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requireAdminRequest(request, {
      requireSameOriginForCookie: true,
    });
    const body = CreateReplyAuthorityGrantSchema.parse(await parseJsonBody(request));
    const grant = await createReplyAuthorityGrant({
      userId: body.userId,
      tenantIds: body.tenantIds,
      scopes: body.scopes,
      note: body.note,
      grantedByUserId: admin.id,
    });

    return jsonOk(
      { grant },
      {
        status: 201,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
