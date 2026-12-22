import { z } from "zod";

import {
  normalizeEmail,
  normalizeInviteCode,
  normalizePhone,
  parseLoginIdentifier,
  ROLL_USER_ROLES,
} from "@/lib/auth/identifier";

export const PhoneSchema = z
  .string()
  .trim()
  .refine((value) => normalizePhone(value) !== null, "请输入有效手机号")
  .transform((value) => normalizePhone(value) ?? value);

export const OptionalPhoneSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  PhoneSchema.optional(),
);

export const EmailSchema = z
  .string()
  .trim()
  .refine((value) => normalizeEmail(value) !== null, "请输入有效邮箱地址")
  .transform((value) => normalizeEmail(value) ?? value);

export const OptionalEmailSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  EmailSchema.optional(),
);

export const LoginIdentifierSchema = z
  .string()
  .trim()
  .min(1, "请输入手机号或邮箱")
  .refine((value) => parseLoginIdentifier(value) !== null, "请输入有效的手机号或邮箱");

export const PasswordSchema = z
  .string()
  .min(8, "密码至少需要 8 位")
  .max(128, "密码不能超过 128 位");

export const InviteCodeSchema = z
  .string()
  .trim()
  .min(6, "请输入有效邀请码")
  .max(128, "邀请码长度无效")
  .transform(normalizeInviteCode);

const OptionalTrimmedSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().min(1).max(120).optional(),
);

export const LoginSchema = z
  .object({
    identifier: LoginIdentifierSchema.optional(),
    phone: LoginIdentifierSchema.optional(),
    password: z.string().min(1, "请输入密码").max(128),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (!data.identifier && !data.phone) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "请输入手机号或邮箱",
        path: ["identifier"],
      });
    }
  })
  .transform((data) => {
    const raw = data.identifier ?? data.phone ?? "";
    const parsed = parseLoginIdentifier(raw);
    if (!parsed) {
      throw new Error("Invalid login identifier");
    }
    return {
      identityType: parsed.type,
      identifier: parsed.identifier,
      password: data.password,
    };
  });

export const RegisterSchema = z
  .object({
    inviteCode: InviteCodeSchema,
    phone: OptionalPhoneSchema,
    email: OptionalEmailSchema,
    password: PasswordSchema,
    displayName: OptionalTrimmedSchema,
    bossUsername: OptionalTrimmedSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (!data.phone && !data.email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "请至少提供手机号（推荐）或邮箱",
        path: ["phone"],
      });
    }
  });

export const SetupPasswordSchema = z
  .object({
    token: z.string().trim().min(16, "设密链接无效").max(256),
    password: PasswordSchema,
    phone: OptionalPhoneSchema,
    displayName: OptionalTrimmedSchema,
  })
  .strict();

export const OAuthAuthorizeApproveSchema = z
  .object({
    clientId: z.string().trim().min(1),
    redirectUri: z.string().trim().min(1),
    state: z.string().trim().min(8).max(256),
    codeChallenge: z.string().trim().min(43).max(128),
    codeChallengeMethod: z.literal("S256"),
    scope: z.string().trim().min(1).max(256).optional(),
    deviceName: OptionalTrimmedSchema,
  })
  .strict();

export const OAuthTokenRequestSchema = z.discriminatedUnion("grant_type", [
  z
    .object({
      grant_type: z.literal("authorization_code"),
      client_id: z.string().trim().min(1),
      code: z.string().trim().min(16).max(512),
      code_verifier: z.string().trim().min(43).max(128),
      redirect_uri: z.string().trim().min(1),
    })
    .strict(),
  z
    .object({
      grant_type: z.literal("refresh_token"),
      client_id: z.string().trim().min(1),
      refresh_token: z.string().trim().min(16).max(512),
    })
    .strict(),
]);

export const OAuthRevokeRequestSchema = z
  .object({
    token: z.string().trim().min(16).max(512),
    client_id: z.string().trim().min(1).optional(),
    token_type_hint: z.enum(["refresh_token", "access_token"]).optional(),
  })
  .strict();

export const CreateInvitationSchema = z
  .object({
    role: z.enum(ROLL_USER_ROLES).default("user"),
    boundPhone: OptionalPhoneSchema,
    boundEmail: OptionalEmailSchema,
    note: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.string().trim().max(240).optional(),
    ),
    maxUses: z.number().int().min(1).max(100).default(1),
    expiresInDays: z.number().int().min(1).max(90).default(7),
  })
  .strict();
