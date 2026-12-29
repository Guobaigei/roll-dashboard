import "server-only";

import { createHmac } from "node:crypto";

import { formatAccessRequestSource } from "@/lib/access-requests/schemas";
import { getAuthIssuer } from "@/lib/auth/jwt";

export type FeishuAccessRequestPayload = {
  id: string;
  name: string;
  phone: string;
  company: string;
  wechatId: string | null;
  note: string | null;
  source: string;
  submissionCount: number;
  createdAt: string;
  existingUserDisplayName?: string | null;
};

export type FeishuNotifyResult = { ok: true } | { ok: false; error: string; skipped?: boolean };

/**
 * Feishu custom bot signature specification:
 * HMAC-SHA256 with key = `${timestamp}\n${secret}` over empty message, base64 encoded.
 */
export function computeFeishuWebhookSign(timestampSec: string, secret: string): string {
  const key = `${timestampSec}\n${secret}`;
  return createHmac("sha256", key).update("").digest("base64");
}

function formatBeijingTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

function sanitizePlainText(value: string, collapseNewlines = false): string {
  const normalized = value.replaceAll("\r\n", "\n").trim();
  if (collapseNewlines) {
    return normalized.replace(/\s*\n+\s*/g, " ");
  }
  return normalized;
}

export function buildAccessRequestFeishuCard(
  payload: FeishuAccessRequestPayload,
  adminReviewUrl: string,
) {
  const titleSuffix = payload.submissionCount > 1 ? `（第 ${payload.submissionCount} 次提交）` : "";

  // Use Feishu native `plain_text` fields for all untrusted user inputs so neither
  // `<at id=all>` mentions nor `[label](url)` phishing links can be injected.
  const fields = [
    { label: "姓名", value: sanitizePlainText(payload.name, true) },
    { label: "手机号", value: sanitizePlainText(payload.phone, true) },
    { label: "公司", value: sanitizePlainText(payload.company, true) },
    {
      label: "微信号",
      value: payload.wechatId ? sanitizePlainText(payload.wechatId, true) : "未填写",
    },
    { label: "来源渠道", value: formatAccessRequestSource(payload.source) },
    { label: "提交时间", value: formatBeijingTime(payload.createdAt) },
  ].map((field) => ({
    is_short: true,
    text: {
      tag: "plain_text",
      content: `${field.label}：${field.value}`,
    },
  }));

  const elements: Array<Record<string, unknown>> = [
    {
      tag: "div",
      fields,
    },
  ];

  if (payload.note) {
    elements.push({
      tag: "div",
      text: {
        tag: "plain_text",
        content: `业务需求：${sanitizePlainText(payload.note)}`,
      },
    });
  }

  if (payload.existingUserDisplayName) {
    elements.push({
      tag: "note",
      elements: [
        {
          tag: "plain_text",
          content: `提示：该手机号已在 Roll 注册（账号：${sanitizePlainText(payload.existingUserDisplayName, true)}），可核实是否需要重置密码或直接登录。`,
        },
      ],
    });
  }

  elements.push(
    { tag: "hr" },
    {
      tag: "action",
      actions: [
        {
          tag: "button",
          text: {
            tag: "plain_text",
            content: "前往后台一键发码",
          },
          type: "primary",
          url: adminReviewUrl,
        },
      ],
    },
  );

  return {
    msg_type: "interactive",
    card: {
      config: {
        wide_screen_mode: true,
      },
      header: {
        template: "orange",
        title: {
          tag: "plain_text",
          content: `新客户申请开通 Roll 账号${titleSuffix}`,
        },
      },
      elements,
    },
  };
}

export function buildAdminAccessRequestUrl(requestId: string): string {
  const returnTo = `/console/admin/invitations?tab=requests&requestId=${encodeURIComponent(requestId)}`;
  return `${getAuthIssuer()}/login?next=${encodeURIComponent(returnTo)}`;
}

export async function sendAccessRequestFeishuAlert(
  payload: FeishuAccessRequestPayload,
): Promise<FeishuNotifyResult> {
  const webhookUrl = process.env.FEISHU_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    return {
      ok: false,
      skipped: true,
      error: "未配置 FEISHU_WEBHOOK_URL",
    };
  }

  const secret = process.env.FEISHU_WEBHOOK_SECRET?.trim();
  const adminReviewUrl = buildAdminAccessRequestUrl(payload.id);
  const body: Record<string, unknown> = buildAccessRequestFeishuCard(payload, adminReviewUrl);

  if (secret) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    body.timestamp = timestamp;
    body.sign = computeFeishuWebhookSign(timestamp, secret);
  }

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });

    const text = await response.text();
    if (!response.ok) {
      return {
        ok: false,
        error: `飞书接口返回 HTTP ${response.status}`,
      };
    }

    try {
      const parsed = JSON.parse(text) as {
        code?: number;
        msg?: string;
        StatusCode?: number;
        StatusMessage?: string;
      };
      const code = parsed.code ?? parsed.StatusCode ?? 0;
      if (code !== 0) {
        return {
          ok: false,
          error: parsed.msg || parsed.StatusMessage || `飞书返回错误码 ${code}`,
        };
      }
    } catch {
      // Non-JSON 2xx response is treated as delivered
    }

    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "飞书通知网络请求失败",
    };
  }
}
