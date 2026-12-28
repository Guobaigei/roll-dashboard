import type { NextRequest } from "next/server";
import { z } from "zod";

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
    const { user, sessionId } = await authenticateRequest(request, {
      requireSameOriginForCookie: true,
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
