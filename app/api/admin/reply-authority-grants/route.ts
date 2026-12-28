import type { NextRequest } from "next/server";
import { z } from "zod";

import { requireAdminRequest } from "@/lib/auth/admin-request";
import { CreateReplyAuthorityGrantSchema } from "@/lib/auth/reply-authority-exchange";
import { parseJsonBody } from "@/lib/auth/request-auth";
import {
  createReplyAuthorityGrant,
  listReplyAuthorityGrantsPage,
  listReplyAuthorityGrantsWithUsers,
} from "@/lib/db/reply-authority-grants";
import { hasPaginationQuery, parsePaginationParams } from "@/lib/http/pagination";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UserIdQuerySchema = z.string().uuid("无效的 userId 查询参数");

export async function GET(request: NextRequest) {
  try {
    await requireAdminRequest(request);
    const params = request.nextUrl.searchParams;
    const rawUserId = params.get("userId");
    const userId = rawUserId ? UserIdQuerySchema.parse(rawUserId) : undefined;
    const includeRevoked = params.get("includeRevoked") === "true";
    const q = params.get("q")?.trim() || undefined;

    if (hasPaginationQuery(params) || q) {
      const { page, pageSize } = parsePaginationParams(params);
      const result = await listReplyAuthorityGrantsPage({
        userId,
        includeRevoked,
        q,
        page,
        pageSize,
      });
      return jsonOk(result, {
        headers: { "Cache-Control": "no-store" },
      });
    }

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
