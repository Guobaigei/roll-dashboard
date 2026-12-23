import type { NextRequest } from "next/server";

import { signReplyAuthorityToken } from "@/lib/auth/jwt";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import {
  narrowReplyAuthorityGrant,
  REPLY_AUTHORITY_AUDIENCE,
  TokenExchangeBodySchema,
} from "@/lib/auth/reply-authority-exchange";
import { authenticateRequest, parseJsonBody } from "@/lib/auth/request-auth";
import { getEffectiveReplyAuthorityGrantForUser } from "@/lib/db/reply-authority-grants";
import { AppError, ForbiddenError } from "@/lib/http/errors";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_REPLY_AUTHORITY_BASE_URL = "https://reply-authority.duliday.com";

function getReplyAuthorityBaseUrl(): string {
  const raw = process.env.REPLY_AUTHORITY_BASE_URL?.trim().replace(/^"(.*)"$/, "$1");
  if (!raw) {
    return DEFAULT_REPLY_AUTHORITY_BASE_URL;
  }
  return raw.replace(/\/+$/, "");
}

export async function POST(request: NextRequest) {
  try {
    const { user } = await authenticateRequest(request, {
      requireSameOriginForCookie: true,
    });

    enforceRateLimit({
      key: `token-exchange:${user.id}`,
      limit: 60,
      windowMs: 60_000,
      message: "签发短期访问票据过于频繁，请稍后再试",
    });

    const body = TokenExchangeBodySchema.parse(await parseJsonBody(request));
    const effective = await getEffectiveReplyAuthorityGrantForUser(user.id);
    if (effective.tenantIds.length === 0) {
      throw new AppError(
        403,
        "NO_REPLY_AUTHORITY_GRANT",
        "当前 Roll 账号尚未开通 Reply Authority 租户授权，请联系管理员配置",
      );
    }

    const narrowed = narrowReplyAuthorityGrant(effective, {
      tenantIds: body.tenantIds,
      scopes: body.scopes,
    });
    if (!narrowed.ok) {
      throw new ForbiddenError(
        narrowed.code === "TENANT_NOT_GRANTED"
          ? "请求的租户超出当前账号授权范围"
          : "请求的权限超出当前账号授权范围",
      );
    }

    const signed = await signReplyAuthorityToken({
      userId: user.id,
      tenantIds: narrowed.tenantIds,
      scopes: narrowed.scopes,
    });

    return jsonOk(
      {
        tokenType: "Bearer" as const,
        accessToken: signed.token,
        expiresIn: signed.expiresIn,
        expiresAt: new Date(signed.expiresAt).toISOString(),
        audience: REPLY_AUTHORITY_AUDIENCE,
        baseUrl: getReplyAuthorityBaseUrl(),
        tenantIds: narrowed.tenantIds,
        scopes: narrowed.scopes,
      },
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
