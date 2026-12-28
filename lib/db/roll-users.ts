import "server-only";

import { Prisma } from "@prisma/client";

import {
  type IdentityType,
  maskEmail,
  maskPhone,
  type RollUserRole,
  type RollUserStatus,
  sha256Hex,
} from "@/lib/auth/identifier";
import { prisma } from "@/lib/db/prisma";
import type { RollUserAccount, SafeRollUser } from "@/lib/db/types";
import { AppError, ForbiddenError, UnauthorizedError } from "@/lib/http/errors";
import { isUuid } from "@/lib/validation/uuid";

const USER_INCLUDE = {
  identities: { orderBy: [{ isPrimary: "desc" as const }, { createdAt: "asc" as const }] },
  recruiterBindings: {
    orderBy: [{ isPrimary: "desc" as const }, { createdAt: "asc" as const }],
  },
};

type PrismaRollUserWithRelations = Prisma.RollUserGetPayload<{
  include: typeof USER_INCLUDE;
}>;

function asRole(value: string): RollUserRole {
  return value === "admin" || value === "operator" ? value : "user";
}

function asStatus(value: string): RollUserStatus {
  return value === "disabled" ? "disabled" : "active";
}

function asIdentityType(value: string): IdentityType {
  if (value === "email" || value === "legacy_supabase") {
    return value;
  }
  return "phone";
}

export function normalizeRollUser(row: PrismaRollUserWithRelations): RollUserAccount {
  const identities = row.identities.map((identity) => ({
    id: identity.id,
    user_id: identity.userId,
    type: asIdentityType(identity.type),
    identifier: identity.identifier,
    verified_at: identity.verifiedAt ? identity.verifiedAt.toISOString() : null,
    is_primary: identity.isPrimary,
    created_at: identity.createdAt.toISOString(),
    updated_at: identity.updatedAt.toISOString(),
  }));

  const recruiterBindings = row.recruiterBindings.map((binding) => ({
    id: binding.id,
    user_id: binding.userId,
    platform: binding.platform,
    username: binding.username,
    is_primary: binding.isPrimary,
    created_at: binding.createdAt.toISOString(),
    updated_at: binding.updatedAt.toISOString(),
  }));

  const phoneIdentity = identities.find((item) => item.type === "phone") ?? null;
  const emailIdentity = identities.find((item) => item.type === "email") ?? null;
  const primaryBinding = recruiterBindings[0] ?? null;

  return {
    id: row.id,
    display_name: row.displayName,
    status: asStatus(row.status),
    role: asRole(row.role),
    password_hash: row.passwordHash,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
    identities,
    recruiter_bindings: recruiterBindings,
    phone: phoneIdentity?.identifier ?? null,
    email: emailIdentity?.identifier ?? null,
    boss_platform: primaryBinding?.platform ?? null,
    boss_username: primaryBinding?.username ?? null,
  };
}

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export async function findRollUserById(id: string): Promise<RollUserAccount | null> {
  if (!isUuid(id)) {
    return null;
  }

  try {
    const user = await prisma.rollUser.findUnique({
      where: { id },
      include: USER_INCLUDE,
    });
    return user ? normalizeRollUser(user) : null;
  } catch (error) {
    console.error("[roll-user] failed to query user by id", {
      code: error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined,
      name: error instanceof Error ? error.name : typeof error,
    });
    throw new AppError(500, "DATABASE_ERROR", "查询用户失败");
  }
}

export async function findRollUserByIdentity(
  type: "phone" | "email",
  identifier: string,
): Promise<RollUserAccount | null> {
  try {
    const identity = await prisma.userIdentity.findUnique({
      where: { type_identifier: { type, identifier } },
      include: {
        user: {
          include: USER_INCLUDE,
        },
      },
    });
    return identity ? normalizeRollUser(identity.user) : null;
  } catch {
    throw new AppError(500, "DATABASE_ERROR", "查询用户失败");
  }
}

export type RegisterWithInvitationInput = {
  inviteCode: string;
  phone?: string;
  email?: string;
  passwordHash: string;
  displayName?: string;
  bossPlatform?: string;
  bossUsername?: string;
};

export async function registerRollUserWithInvitation(
  input: RegisterWithInvitationInput,
): Promise<RollUserAccount> {
  const codeHash = sha256Hex(input.inviteCode);
  const now = new Date();

  try {
    const created = await prisma.$transaction(async (tx) => {
      const invitation = await tx.invitation.findUnique({
        where: { codeHash },
      });

      if (!invitation || invitation.revokedAt !== null) {
        throw new ForbiddenError("邀请码无效或已失效");
      }

      if (invitation.expiresAt <= now) {
        throw new ForbiddenError("邀请码已过期");
      }

      if (invitation.usedCount >= invitation.maxUses) {
        throw new ForbiddenError("邀请码已被使用完毕");
      }

      if (invitation.boundPhone && input.phone !== invitation.boundPhone) {
        throw new ForbiddenError("该邀请码已绑定指定手机号，请使用对应手机号注册");
      }

      if (invitation.boundEmail && input.email !== invitation.boundEmail) {
        throw new ForbiddenError("该邀请码已绑定指定邮箱，请使用对应邮箱注册");
      }

      // Atomic consumption guard against concurrent redemptions.
      const consumed = await tx.invitation.updateMany({
        where: {
          id: invitation.id,
          revokedAt: null,
          expiresAt: { gt: now },
          usedCount: { lt: invitation.maxUses },
        },
        data: {
          usedCount: { increment: 1 },
        },
      });
      if (consumed.count !== 1) {
        throw new ForbiddenError("邀请码已被使用或已失效");
      }

      const displayName =
        input.displayName?.trim() ||
        input.bossUsername?.trim() ||
        (input.phone ? (maskPhone(input.phone) ?? input.phone) : null) ||
        (input.email ? input.email.split("@")[0] : null) ||
        "Roll 用户";

      const identitiesToCreate: Array<{
        type: "phone" | "email";
        identifier: string;
        isPrimary: boolean;
      }> = [];
      if (input.phone) {
        identitiesToCreate.push({
          type: "phone",
          identifier: input.phone,
          isPrimary: true,
        });
      }
      if (input.email) {
        identitiesToCreate.push({
          type: "email",
          identifier: input.email,
          isPrimary: !input.phone,
        });
      }

      return tx.rollUser.create({
        data: {
          displayName,
          status: "active",
          role: asRole(invitation.role),
          passwordHash: input.passwordHash,
          identities: {
            create: identitiesToCreate,
          },
          ...(input.bossUsername
            ? {
                recruiterBindings: {
                  create: {
                    platform: input.bossPlatform ?? "zhipin",
                    username: input.bossUsername,
                    isPrimary: true,
                  },
                },
              }
            : {}),
        },
        include: USER_INCLUDE,
      });
    });

    return normalizeRollUser(created);
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (isUniqueViolation(error)) {
      throw new AppError(409, "CONFLICT", "手机号、邮箱或 Boss 用户名已被注册");
    }
    throw new AppError(500, "DATABASE_ERROR", "创建用户失败");
  }
}

export type UpdateRollUserAccountInput = {
  displayName?: string;
  phone?: string | null;
  email?: string | null;
  passwordHash?: string;
  bossPlatform?: string;
  bossUsername?: string | null;
};

export async function updateRollUserAccount(
  userId: string,
  input: UpdateRollUserAccountInput,
): Promise<RollUserAccount> {
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.rollUser.findUnique({
        where: { id: userId },
        include: USER_INCLUDE,
      });
      if (!existing) {
        throw new UnauthorizedError("用户不存在");
      }

      const currentPhone = existing.identities.find((item) => item.type === "phone");
      const currentEmail = existing.identities.find((item) => item.type === "email");
      const nextPhone =
        input.phone === undefined ? (currentPhone?.identifier ?? null) : input.phone;
      const nextEmail =
        input.email === undefined ? (currentEmail?.identifier ?? null) : input.email;

      if (!nextPhone && !nextEmail) {
        throw new AppError(
          400,
          "AT_LEAST_ONE_IDENTITY_REQUIRED",
          "手机号和邮箱至少需要保留一项登录方式",
        );
      }

      await tx.rollUser.update({
        where: { id: userId },
        data: {
          ...(input.displayName ? { displayName: input.displayName } : {}),
          ...(input.passwordHash ? { passwordHash: input.passwordHash } : {}),
        },
      });

      if (input.phone !== undefined) {
        if (input.phone === null) {
          if (currentPhone) {
            await tx.userIdentity.delete({ where: { id: currentPhone.id } });
            if (currentEmail && !currentEmail.isPrimary) {
              await tx.userIdentity.update({
                where: { id: currentEmail.id },
                data: { isPrimary: true },
              });
            }
          }
        } else if (currentPhone) {
          if (currentPhone.identifier !== input.phone) {
            await tx.userIdentity.update({
              where: { id: currentPhone.id },
              data: { identifier: input.phone, verifiedAt: null },
            });
          }
        } else {
          await tx.userIdentity.create({
            data: {
              userId,
              type: "phone",
              identifier: input.phone,
              isPrimary: true,
            },
          });
        }
      }

      if (input.email !== undefined) {
        if (input.email === null) {
          if (currentEmail) {
            await tx.userIdentity.delete({ where: { id: currentEmail.id } });
          }
        } else if (currentEmail) {
          if (currentEmail.identifier !== input.email) {
            await tx.userIdentity.update({
              where: { id: currentEmail.id },
              data: { identifier: input.email, verifiedAt: null },
            });
          }
        } else {
          await tx.userIdentity.create({
            data: {
              userId,
              type: "email",
              identifier: input.email,
              isPrimary: !nextPhone,
            },
          });
        }
      }

      if (input.bossUsername !== undefined) {
        const platform = input.bossPlatform ?? "zhipin";
        const currentBinding = existing.recruiterBindings[0];
        if (input.bossUsername === null) {
          if (currentBinding) {
            await tx.userRecruiterBinding.deleteMany({
              where: { userId, platform },
            });
          }
        } else if (currentBinding) {
          await tx.userRecruiterBinding.update({
            where: { id: currentBinding.id },
            data: { platform, username: input.bossUsername },
          });
        } else {
          await tx.userRecruiterBinding.create({
            data: {
              userId,
              platform,
              username: input.bossUsername,
              isPrimary: true,
            },
          });
        }
      }

      const reloaded = await tx.rollUser.findUniqueOrThrow({
        where: { id: userId },
        include: USER_INCLUDE,
      });
      return reloaded;
    });

    return normalizeRollUser(updated);
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (isUniqueViolation(error)) {
      throw new AppError(409, "CONFLICT", "手机号、邮箱或 Boss 用户名已被其他账号使用");
    }
    throw new AppError(500, "DATABASE_ERROR", "更新账号信息失败");
  }
}

export async function consumePasswordSetupToken(input: {
  rawToken: string;
  passwordHash: string;
  phone?: string;
  displayName?: string;
}): Promise<RollUserAccount> {
  const tokenHash = sha256Hex(input.rawToken);
  const now = new Date();

  try {
    const user = await prisma.$transaction(async (tx) => {
      const record = await tx.passwordSetupToken.findUnique({
        where: { tokenHash },
      });

      if (!record || record.consumedAt !== null || record.expiresAt <= now) {
        throw new AppError(400, "INVALID_TOKEN", "设密链接无效或已过期，请联系管理员重新生成");
      }

      const consumed = await tx.passwordSetupToken.updateMany({
        where: {
          id: record.id,
          consumedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      });
      if (consumed.count !== 1) {
        throw new AppError(400, "INVALID_TOKEN", "设密链接已被使用");
      }

      const existing = await tx.rollUser.findUnique({
        where: { id: record.userId },
        include: USER_INCLUDE,
      });
      if (!existing || existing.status !== "active") {
        throw new ForbiddenError("该账号不可用");
      }

      await tx.rollUser.update({
        where: { id: existing.id },
        data: {
          passwordHash: input.passwordHash,
          ...(input.displayName ? { displayName: input.displayName } : {}),
        },
      });

      // Revoke all previously issued sessions/refresh token families so password resets
      // immediately sever compromised Web, CLI, and Desktop sessions.
      await tx.authSession.updateMany({
        where: { userId: existing.id, revokedAt: null },
        data: { revokedAt: now },
      });

      if (input.phone) {
        const hasPhone = existing.identities.some((item) => item.type === "phone");
        if (!hasPhone) {
          await tx.userIdentity.create({
            data: {
              userId: existing.id,
              type: "phone",
              identifier: input.phone,
              isPrimary: true,
            },
          });
        }
      }

      return tx.rollUser.findUniqueOrThrow({
        where: { id: existing.id },
        include: USER_INCLUDE,
      });
    });

    return normalizeRollUser(user);
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (isUniqueViolation(error)) {
      throw new AppError(409, "CONFLICT", "该手机号已被其他账号绑定");
    }
    throw new AppError(500, "DATABASE_ERROR", "设置密码失败");
  }
}

export function toSafeRollUser(user: RollUserAccount): SafeRollUser {
  return {
    id: user.id,
    displayName: user.display_name,
    role: user.role,
    status: user.status,
    phone: user.phone,
    maskedPhone: maskPhone(user.phone),
    email: user.email,
    maskedEmail: maskEmail(user.email),
    bossPlatform: user.boss_platform,
    bossUsername: user.boss_username,
    createdAt: user.created_at,
  };
}

/** OAuth userinfo / external client projection: never exposes full raw phone or internal flags. */
export function toOAuthUserInfo(user: RollUserAccount) {
  return {
    sub: user.id,
    id: user.id,
    displayName: user.display_name,
    role: user.role,
    maskedPhone: maskPhone(user.phone),
    maskedEmail: maskEmail(user.email),
  };
}
