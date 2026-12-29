import { z } from "zod";

import { ROLL_USER_ROLES } from "@/lib/auth/identifier";
import { PhoneSchema } from "@/lib/auth/schemas";

export const ACCESS_REQUEST_STATUSES = ["pending", "approved", "rejected"] as const;
export type AccessRequestStatus = (typeof ACCESS_REQUEST_STATUSES)[number];

const OptionalShortText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().trim().max(max).optional(),
  );

export function normalizeAccessRequestSource(raw: string | null | undefined): string {
  const cleaned = (raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 40);
  return cleaned || "direct";
}

export function formatAccessRequestSource(source: string | null | undefined): string {
  switch ((source ?? "").trim().toLowerCase()) {
    case "desktop":
      return "Roll Desktop 扫码";
    case "web_register":
      return "官网注册页";
    case "homepage":
      return "官网首页";
    case "direct":
    case "":
      return "直接访问";
    default:
      return source ?? "直接访问";
  }
}

export const CreateAccessRequestSchema = z
  .object({
    phone: PhoneSchema,
    name: z.string().trim().min(1, "请填写您的姓名").max(60, "姓名不能超过 60 个字符"),
    company: z
      .string()
      .trim()
      .min(1, "请填写公司或团队名称")
      .max(120, "公司名称不能超过 120 个字符"),
    wechatId: OptionalShortText(64),
    note: OptionalShortText(400),
    source: OptionalShortText(40),
    // Hidden honeypot field — real users leave this empty
    website: z.string().max(200).optional(),
  })
  .strict();

export const IssueAccessRequestInvitationSchema = z
  .object({
    role: z.enum(ROLL_USER_ROLES).default("user"),
    bindPhone: z.boolean().default(true),
    maxUses: z.number().int().min(1).max(100).default(1),
    expiresInDays: z.number().int().min(1).max(90).default(7),
    note: OptionalShortText(240),
  })
  .strict();

export const UpdateAccessRequestStatusSchema = z
  .object({
    status: z.enum(["pending", "rejected"]),
    reviewNote: OptionalShortText(240),
  })
  .strict();

export function buildInvitationShareMessage(input: {
  name: string;
  inviteCode: string;
  registerUrl: string;
  expiresAt: string;
}): string {
  const date = new Date(input.expiresAt);
  const formattedExpiry = Number.isNaN(date.getTime())
    ? input.expiresAt
    : new Intl.DateTimeFormat("zh-CN", {
        timeZone: "Asia/Shanghai",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(date);

  return [
    `${input.name} 你好，你的 Roll（花卷）专属邀请码已开通：`,
    `邀请码：${input.inviteCode}`,
    `快速注册链接：${input.registerUrl}`,
    `有效期至：${formattedExpiry}，使用申请时填写的手机号即可完成注册，注册后可直接在 Roll 桌面端登录使用。`,
  ].join("\n");
}
