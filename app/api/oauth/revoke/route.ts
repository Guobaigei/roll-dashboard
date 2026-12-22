import { type NextRequest, NextResponse } from "next/server";

import { enforceRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import { OAuthRevokeRequestSchema } from "@/lib/auth/schemas";
import { revokeOAuthSessionByRefreshToken } from "@/lib/db/auth-sessions";
import { AppError } from "@/lib/http/errors";
import { handleRouteError } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function parseRevokeBody(request: NextRequest): Promise<Record<string, unknown>> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(await request.text());
    return Object.fromEntries(params.entries());
  }

  try {
    const parsed = (await request.json()) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new AppError(400, "BAD_REQUEST", "请求体格式无效");
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(400, "BAD_REQUEST", "请求体不是有效的 JSON");
  }
}

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    enforceRateLimit({
      key: `oauth-revoke:ip:${ip}`,
      limit: 60,
      windowMs: 60_000,
    });

    const body = OAuthRevokeRequestSchema.parse(await parseRevokeBody(request));
    await revokeOAuthSessionByRefreshToken({
      refreshToken: body.token,
      clientId: body.client_id,
    });

    // Per RFC 7009, always respond 200 even if token was already revoked or unknown.
    return NextResponse.json({ revoked: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
