import type { NextRequest } from "next/server";
import { z } from "zod";

import { enforceRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import { authenticateRequest, parseJsonBody } from "@/lib/auth/request-auth";
import { PasswordSchema } from "@/lib/auth/schemas";
import { changeUserPassword } from "@/lib/db/account-security";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ChangePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "请输入当前密码").max(128),
    newPassword: PasswordSchema,
    revokeOtherSessions: z.boolean().default(true),
  })
  .strict();

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    enforceRateLimit({
      key: `change-password:ip:${ip}`,
      limit: 20,
      windowMs: 60_000,
      message: "修改密码尝试过于频繁，请 1 分钟后再试",
    });

    const { user, sessionId } = await authenticateRequest(request, {
      requireSameOriginForCookie: true,
    });

    enforceRateLimit({
      key: `change-password:user:${user.id}`,
      limit: 8,
      windowMs: 60_000,
      message: "该账号修改密码尝试过于频繁，请稍后再试",
    });

    const body = ChangePasswordSchema.parse(await parseJsonBody(request));
    const result = await changeUserPassword({
      userId: user.id,
      currentSessionId: sessionId,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
      revokeOtherSessions: body.revokeOtherSessions,
    });

    return jsonOk(
      { ok: true, revokedSessionCount: result.revokedSessionCount },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
