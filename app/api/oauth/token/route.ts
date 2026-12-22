import { type NextRequest, NextResponse } from "next/server";

import { signRollAccessToken } from "@/lib/auth/jwt";
import {
  DEFAULT_OAUTH_SCOPE,
  getOAuthClient,
  isValidLoopbackRedirectUri,
  verifyPkceS256,
} from "@/lib/auth/oauth";
import { enforceRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import { OAuthTokenRequestSchema } from "@/lib/auth/schemas";
import { createOAuthSession, rotateOAuthRefreshSession } from "@/lib/db/auth-sessions";
import { consumeOAuthAuthorizationCode } from "@/lib/db/oauth-codes";
import { findRollUserById, toOAuthUserInfo } from "@/lib/db/roll-users";
import { handleRouteError } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
  Pragma: "no-cache",
};

function oauthError(status: number, error: string, description: string) {
  return NextResponse.json(
    {
      error,
      error_description: description,
      message: description,
    },
    { status, headers: NO_STORE_HEADERS },
  );
}

async function parseTokenBody(request: NextRequest): Promise<Record<string, unknown> | null> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(await request.text());
    return Object.fromEntries(params.entries());
  }

  try {
    const parsed = (await request.json()) as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    enforceRateLimit({
      key: `oauth-token:ip:${ip}`,
      limit: 60,
      windowMs: 60_000,
      message: "令牌交换请求过于频繁，请稍后再试",
    });

    const rawBody = await parseTokenBody(request);
    if (!rawBody) {
      return oauthError(400, "invalid_request", "请求体必须为有效的 JSON 或表单参数");
    }
    const parsed = OAuthTokenRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return oauthError(400, "invalid_request", parsed.error.issues[0]?.message ?? "请求参数无效");
    }

    const body = parsed.data;
    const client = getOAuthClient(body.client_id);
    if (!client) {
      return oauthError(400, "invalid_client", "未知的客户端标识");
    }

    if (body.grant_type === "authorization_code") {
      if (!isValidLoopbackRedirectUri(body.redirect_uri)) {
        return oauthError(400, "invalid_request", "redirect_uri 不合法");
      }

      const authCode = await consumeOAuthAuthorizationCode(body.code);
      if (!authCode) {
        return oauthError(400, "invalid_grant", "授权码无效、已过期或已被使用");
      }

      if (authCode.clientId !== client.clientId || authCode.redirectUri !== body.redirect_uri) {
        return oauthError(400, "invalid_grant", "授权码与客户端或回调地址不匹配");
      }

      if (!verifyPkceS256(body.code_verifier, authCode.codeChallenge)) {
        return oauthError(400, "invalid_grant", "PKCE 校验失败");
      }

      const user = await findRollUserById(authCode.userId);
      if (!user || user.status !== "active") {
        return oauthError(400, "account_disabled", "账号不存在或已被禁用");
      }

      const session = await createOAuthSession({
        userId: user.id,
        clientType: client.clientType,
        clientId: client.clientId,
        deviceName: authCode.deviceName,
      });

      const signed = await signRollAccessToken({
        userId: user.id,
        sessionId: session.sessionId,
        clientId: client.clientId,
        role: user.role,
        scope: authCode.scope,
      });

      return NextResponse.json(
        {
          token_type: "Bearer",
          access_token: signed.token,
          refresh_token: session.refreshToken,
          expires_in: signed.expiresIn,
          scope: authCode.scope,
          user: toOAuthUserInfo(user),
        },
        { headers: NO_STORE_HEADERS },
      );
    }

    const rotated = await rotateOAuthRefreshSession({
      refreshToken: body.refresh_token,
      clientId: client.clientId,
    });
    if (!rotated.ok) {
      return oauthError(400, rotated.code, rotated.message);
    }

    const user = await findRollUserById(rotated.userId);
    if (!user || user.status !== "active") {
      return oauthError(400, "account_disabled", "账号不存在或已被禁用");
    }

    const signed = await signRollAccessToken({
      userId: user.id,
      sessionId: rotated.sessionId,
      clientId: client.clientId,
      role: user.role,
      scope: DEFAULT_OAUTH_SCOPE,
    });

    return NextResponse.json(
      {
        token_type: "Bearer",
        access_token: signed.token,
        refresh_token: rotated.refreshToken,
        expires_in: signed.expiresIn,
        scope: DEFAULT_OAUTH_SCOPE,
        user: toOAuthUserInfo(user),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
