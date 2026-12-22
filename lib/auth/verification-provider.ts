import "server-only";

import { randomInt } from "node:crypto";

import { sha256Hex } from "@/lib/auth/identifier";
import { prisma } from "@/lib/db/prisma";
import { AppError } from "@/lib/http/errors";

export type VerificationChannel = "sms" | "email";
export type VerificationPurpose = "login" | "bind_phone" | "bind_email" | "reset_password";

export interface VerificationCodeProvider {
  readonly channel: VerificationChannel;
  isEnabled(): boolean;
  send(target: string, code: string, purpose: VerificationPurpose): Promise<void>;
}

/**
 * Phase 1 default provider while Aliyun SMS / SMTP credentials are pending.
 * Switching to live SMS later only requires supplying an AliyunSmsVerificationProvider.
 */
class DisabledVerificationProvider implements VerificationCodeProvider {
  readonly channel: VerificationChannel;

  constructor(channel: VerificationChannel) {
    this.channel = channel;
  }

  isEnabled(): boolean {
    return false;
  }

  async send(): Promise<void> {
    throw new AppError(
      503,
      "VERIFICATION_CHANNEL_DISABLED",
      this.channel === "sms"
        ? "短信验证码服务尚未开启，请使用邀请码或密码登录"
        : "邮箱验证码服务尚未开启，请联系管理员",
    );
  }
}

const CODE_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;

export function getVerificationProvider(channel: VerificationChannel): VerificationCodeProvider {
  return new DisabledVerificationProvider(channel);
}

export function isSmsVerificationEnabled(): boolean {
  return process.env.SMS_ENABLED === "true" && getVerificationProvider("sms").isEnabled();
}

export async function issueVerificationCode(options: {
  channel: VerificationChannel;
  target: string;
  purpose: VerificationPurpose;
}) {
  const provider = getVerificationProvider(options.channel);
  if (!provider.isEnabled()) {
    throw new AppError(503, "VERIFICATION_CHANNEL_DISABLED", "验证码服务尚未启用");
  }

  const now = new Date();
  const recent = await prisma.verificationCode.findFirst({
    where: {
      channel: options.channel,
      target: options.target,
      purpose: options.purpose,
      createdAt: { gt: new Date(now.getTime() - RESEND_COOLDOWN_MS) },
    },
    orderBy: { createdAt: "desc" },
  });
  if (recent) {
    throw new AppError(429, "RATE_LIMITED", "验证码发送过于频繁，请 60 秒后重试");
  }

  const code = String(randomInt(100_000, 1_000_000));
  const record = await prisma.verificationCode.create({
    data: {
      channel: options.channel,
      target: options.target,
      purpose: options.purpose,
      codeHash: sha256Hex(`${options.channel}:${options.target}:${options.purpose}:${code}`),
      expiresAt: new Date(now.getTime() + CODE_TTL_MS),
    },
  });

  await provider.send(options.target, code, options.purpose);
  return { id: record.id, expiresAt: record.expiresAt };
}

export async function verifyAndConsumeCode(options: {
  channel: VerificationChannel;
  target: string;
  purpose: VerificationPurpose;
  code: string;
}): Promise<boolean> {
  const now = new Date();
  const latest = await prisma.verificationCode.findFirst({
    where: {
      channel: options.channel,
      target: options.target,
      purpose: options.purpose,
      consumedAt: null,
      expiresAt: { gt: now },
    },
    orderBy: { createdAt: "desc" },
  });

  if (!latest || latest.attempts >= latest.maxAttempts) {
    return false;
  }

  const expectedHash = sha256Hex(
    `${options.channel}:${options.target}:${options.purpose}:${options.code.trim()}`,
  );

  if (latest.codeHash !== expectedHash) {
    await prisma.verificationCode.update({
      where: { id: latest.id },
      data: { attempts: { increment: 1 } },
    });
    return false;
  }

  const consumed = await prisma.verificationCode.updateMany({
    where: { id: latest.id, consumedAt: null },
    data: { consumedAt: now },
  });
  return consumed.count === 1;
}
