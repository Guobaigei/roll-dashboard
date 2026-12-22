import type { NextRequest } from "next/server";

import { hashPassword } from "@/lib/auth/password";
import { enforceRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import { RegisterSchema } from "@/lib/auth/schemas";
import { setSessionCookie } from "@/lib/auth/session";
import { registerRollUserWithInvitation, toSafeRollUser } from "@/lib/db/roll-users";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    enforceRateLimit({
      key: `register:ip:${ip}`,
      limit: 10,
      windowMs: 60_000,
      message: "注册尝试过于频繁，请稍后再试",
    });

    const body = RegisterSchema.parse(await request.json());
    const passwordHash = await hashPassword(body.password);

    const user = await registerRollUserWithInvitation({
      inviteCode: body.inviteCode,
      phone: body.phone,
      email: body.email,
      passwordHash,
      displayName: body.displayName,
      bossPlatform: "zhipin",
      bossUsername: body.bossUsername,
    });

    await setSessionCookie(user.id, request.headers.get("user-agent")?.slice(0, 120));

    return jsonOk({ user: toSafeRollUser(user) }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
