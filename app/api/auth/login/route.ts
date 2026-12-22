import type { NextRequest } from "next/server";

import { verifyPassword } from "@/lib/auth/password";
import { enforceRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import { LoginSchema } from "@/lib/auth/schemas";
import { setSessionCookie } from "@/lib/auth/session";
import { findRollUserByIdentity, toSafeRollUser } from "@/lib/db/roll-users";
import { ForbiddenError, UnauthorizedError } from "@/lib/http/errors";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    enforceRateLimit({
      key: `login:ip:${ip}`,
      limit: 20,
      windowMs: 60_000,
      message: "登录尝试过于频繁，请 1 分钟后再试",
    });

    const body = LoginSchema.parse(await request.json());
    enforceRateLimit({
      key: `login:id:${body.identityType}:${body.identifier}`,
      limit: 10,
      windowMs: 60_000,
      message: "该账号登录尝试过多，请稍后再试",
    });

    const user = await findRollUserByIdentity(body.identityType, body.identifier);

    if (!user) {
      throw new UnauthorizedError("账号或密码错误");
    }

    if (user.status !== "active") {
      throw new ForbiddenError("该账号已被禁用，请联系管理员");
    }

    if (!user.password_hash) {
      throw new UnauthorizedError("该迁移账号尚未设置密码，请使用设密链接完成激活");
    }

    const validPassword = await verifyPassword(user.password_hash, body.password);
    if (!validPassword) {
      throw new UnauthorizedError("账号或密码错误");
    }

    await setSessionCookie(user.id, request.headers.get("user-agent")?.slice(0, 120));

    return jsonOk({ user: toSafeRollUser(user) });
  } catch (error) {
    return handleRouteError(error);
  }
}
