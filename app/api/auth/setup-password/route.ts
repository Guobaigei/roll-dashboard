import type { NextRequest } from "next/server";

import { hashPassword } from "@/lib/auth/password";
import { enforceRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import { parseJsonBody } from "@/lib/auth/request-auth";
import { SetupPasswordSchema } from "@/lib/auth/schemas";
import { setSessionCookie } from "@/lib/auth/session";
import { consumePasswordSetupToken, toSafeRollUser } from "@/lib/db/roll-users";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    enforceRateLimit({
      key: `setup-password:ip:${ip}`,
      limit: 10,
      windowMs: 60_000,
      message: "操作过于频繁，请稍后再试",
    });

    const body = SetupPasswordSchema.parse(await parseJsonBody(request));
    const passwordHash = await hashPassword(body.password);
    const user = await consumePasswordSetupToken({
      rawToken: body.token,
      passwordHash,
      phone: body.phone,
      displayName: body.displayName,
    });

    await setSessionCookie(user.id, request.headers.get("user-agent")?.slice(0, 120));

    return jsonOk({ user: toSafeRollUser(user) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
