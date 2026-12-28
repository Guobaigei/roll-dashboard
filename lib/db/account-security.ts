import "server-only";

import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { revokeOtherUserAuthSessions } from "@/lib/db/auth-sessions";
import { prisma } from "@/lib/db/prisma";
import { AppError, UnauthorizedError } from "@/lib/http/errors";

export async function changeUserPassword(input: {
  userId: string;
  currentSessionId: string;
  currentPassword: string;
  newPassword: string;
  revokeOtherSessions: boolean;
}): Promise<{ revokedSessionCount: number }> {
  const existing = await prisma.rollUser.findUnique({
    where: { id: input.userId },
    select: { id: true, status: true, passwordHash: true },
  });

  if (!existing || existing.status !== "active") {
    throw new UnauthorizedError("账号不存在或不可用");
  }

  if (!existing.passwordHash) {
    throw new AppError(400, "PASSWORD_NOT_SET", "当前账号尚未设置密码，请通过激活链接设置");
  }

  const valid = await verifyPassword(existing.passwordHash, input.currentPassword);
  if (!valid) {
    throw new AppError(400, "INVALID_PASSWORD", "当前密码不正确");
  }

  if (input.currentPassword === input.newPassword) {
    throw new AppError(400, "PASSWORD_UNCHANGED", "新密码不能与当前密码相同");
  }

  const nextHash = await hashPassword(input.newPassword);
  await prisma.rollUser.update({
    where: { id: existing.id },
    data: { passwordHash: nextHash },
  });

  if (!input.revokeOtherSessions) {
    return { revokedSessionCount: 0 };
  }

  const { revokedCount } = await revokeOtherUserAuthSessions(existing.id, input.currentSessionId);
  return { revokedSessionCount: revokedCount };
}
