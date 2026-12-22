import type { NextRequest } from "next/server";

import { requireCurrentUser } from "@/lib/auth/current-user";
import { getAuthIssuer } from "@/lib/auth/jwt";
import { DEFAULT_OAUTH_SCOPE, getOAuthClient, isValidLoopbackRedirectUri } from "@/lib/auth/oauth";
import { OAuthAuthorizeApproveSchema } from "@/lib/auth/schemas";
import { issueOAuthAuthorizationCode } from "@/lib/db/oauth-codes";
import { AppError, ForbiddenError } from "@/lib/http/errors";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function assertSameOrigin(request: NextRequest) {
  const allowedOrigins = new Set<string>([request.nextUrl.origin]);
  try {
    allowedOrigins.add(new URL(getAuthIssuer()).origin);
  } catch {
    // Ignore malformed issuer override.
  }

  const origin = request.headers.get("origin");
  if (origin) {
    if (!allowedOrigins.has(origin)) {
      throw new ForbiddenError("跨站授权请求已被拒绝");
    }
    return;
  }

  const referer = request.headers.get("referer");
  if (referer) {
    try {
      if (allowedOrigins.has(new URL(referer).origin)) {
        return;
      }
    } catch {
      // Malformed referer falls through to rejection.
    }
  }

  throw new ForbiddenError("缺少同源校验头，已拒绝授权请求");
}

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const user = await requireCurrentUser();
    const body = OAuthAuthorizeApproveSchema.parse(await request.json());

    const client = getOAuthClient(body.clientId);
    if (!client) {
      throw new AppError(400, "INVALID_CLIENT", "未知的 OAuth 客户端");
    }

    if (!isValidLoopbackRedirectUri(body.redirectUri)) {
      throw new AppError(400, "INVALID_REDIRECT_URI", "仅允许本机 loopback 回调地址");
    }

    const { code } = await issueOAuthAuthorizationCode({
      userId: user.id,
      clientId: client.clientId,
      redirectUri: body.redirectUri,
      codeChallenge: body.codeChallenge,
      scope: body.scope ?? DEFAULT_OAUTH_SCOPE,
      deviceName: body.deviceName,
    });

    const callbackUrl = new URL(body.redirectUri);
    callbackUrl.searchParams.set("code", code);
    callbackUrl.searchParams.set("state", body.state);

    return jsonOk(
      { redirectUrl: callbackUrl.toString() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
