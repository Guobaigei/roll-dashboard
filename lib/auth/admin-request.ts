import "server-only";

import type { NextRequest } from "next/server";

import { authenticateRequest } from "@/lib/auth/request-auth";
import type { RollUserAccount } from "@/lib/db/types";
import { ForbiddenError } from "@/lib/http/errors";

export async function requireAdminRequest(
  request: NextRequest,
  options?: { requireSameOriginForCookie?: boolean },
): Promise<RollUserAccount> {
  const { user } = await authenticateRequest(request, options);
  if (user.role !== "admin") {
    throw new ForbiddenError("仅管理员可执行此操作");
  }
  return user;
}
