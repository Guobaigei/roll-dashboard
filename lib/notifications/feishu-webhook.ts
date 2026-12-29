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

function formatBeijingTime(iso: string, short = false): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  if (short) {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date);
  }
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

/**
 * Strip `+86` for CN mainland numbers so sales/admins can double-click and copy
 * the 11-digit number directly into WeChat search or dialer.
 */
function formatDisplayPhone(phone: string): string {
  const clean = sanitizePlainText(phone, true);
  if (/^\+861[3-9]\d{9}$/.test(clean)) {
    return clean.slice(3);
  }
  return clean;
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
  const sourceLabel = formatAccessRequestSource(payload.source);
  const shortTime = formatBeijingTime(payload.createdAt, true);
  const fullTime = formatBeijingTime(payload.createdAt, false);
  const displayName = sanitizePlainText(payload.name, true);
  const displayCompany = sanitizePlainText(payload.company, true);
  const displayPhone = formatDisplayPhone(payload.phone);
  const displayWechat = payload.wechatId ? sanitizePlainText(payload.wechatId, true) : null;

  const headerTags: Array<Record<string, unknown>> = [
    {
      tag: "text_tag",
      text: {
        tag: "plain_text",
        content: "待发码",
      },
      color: "orange",
    },
  ];

  if (payload.submissionCount > 1) {
    headerTags.push({
      tag: "text_tag",
      text: {
        tag: "plain_text",
        content: `第 ${payload.submissionCount} 次提交`,
      },
      color: "indigo",
    });
  }

  if (payload.existingUserDisplayName) {
    headerTags.push({
      tag: "text_tag",
      text: {
        tag: "plain_text",
        content: "已注册",
      },
      color: "blue",
    });
  }

  // All untrusted user inputs are rendered exclusively in Feishu native `plain_text`
  // blocks (zero `lark_md` / `markdown` tags), preventing `<at id=all>` or link injection.
  const bodyElements: Array<Record<string, unknown>> = [
    // Hero identity block: applicant name + company
    {
      tag: "column_set",
      flex_mode: "none",
      background_style: "default",
      columns: [
        {
          tag: "column",
          width: "weighted",
          weight: 1,
          vertical_spacing: "2px",
          elements: [
            {
              tag: "div",
              text: {
                tag: "plain_text",
                content: displayName,
                text_size: "heading",
                text_color: "default",
              },
            },
            {
              tag: "div",
              text: {
                tag: "plain_text",
                content: displayCompany,
                text_size: "normal",
                text_color: "grey",
              },
            },
          ],
        },
      ],
    },
    // Structured contact card: phone + WeChat ID in a soft grey two-column container
    {
      tag: "column_set",
      flex_mode: "bisect",
      background_style: "grey",
      horizontal_spacing: "default",
      columns: [
        {
          tag: "column",
          width: "weighted",
          weight: 1,
          vertical_align: "top",
          vertical_spacing: "4px",
          padding: "8px 10px 8px 10px",
          elements: [
            {
              tag: "div",
              text: {
                tag: "plain_text",
                content: "手机号",
                text_size: "notation",
                text_color: "grey",
              },
            },
            {
              tag: "div",
              text: {
                tag: "plain_text",
                content: displayPhone,
                text_size: "normal",
                text_color: "default",
              },
            },
          ],
        },
        {
          tag: "column",
          width: "weighted",
          weight: 1,
          vertical_align: "top",
          vertical_spacing: "4px",
          padding: "8px 10px 8px 10px",
          elements: [
            {
              tag: "div",
              text: {
                tag: "plain_text",
                content: "微信号",
                text_size: "notation",
                text_color: "grey",
              },
            },
            {
              tag: "div",
              text: {
                tag: "plain_text",
                content: displayWechat ?? "未填写",
                text_size: "normal",
                text_color: displayWechat ? "default" : "grey",
              },
            },
          ],
        },
      ],
    },
  ];

  if (payload.note) {
    bodyElements.push({
      tag: "column_set",
      flex_mode: "none",
      background_style: "default",
      columns: [
        {
          tag: "column",
          width: "weighted",
          weight: 1,
          vertical_spacing: "4px",
          elements: [
            {
              tag: "div",
              text: {
                tag: "plain_text",
                content: "业务需求",
                text_size: "notation",
                text_color: "grey",
              },
            },
            {
              tag: "div",
              text: {
                tag: "plain_text",
                content: sanitizePlainText(payload.note),
                text_size: "normal",
                text_color: "default",
              },
            },
          ],
        },
      ],
    });
  }

  if (payload.existingUserDisplayName) {
    bodyElements.push({
      tag: "column_set",
      flex_mode: "none",
      background_style: "grey",
      columns: [
        {
          tag: "column",
          width: "weighted",
          weight: 1,
          padding: "8px 10px 8px 10px",
          elements: [
            {
              tag: "div",
              text: {
                tag: "plain_text",
                content: `已有账号提醒：该手机号已在 Roll 注册（${sanitizePlainText(payload.existingUserDisplayName, true)}），可先核实是否需要重置密码或直接引导登录。`,
                text_size: "notation",
                text_color: "default",
              },
            },
          ],
        },
      ],
    });
  }

  bodyElements.push(
    { tag: "hr" },
    {
      tag: "button",
      type: "primary",
      width: "fill",
      size: "medium",
      text: {
        tag: "plain_text",
        content: "前往后台一键发码",
      },
      behaviors: [
        {
          type: "open_url",
          default_url: adminReviewUrl,
          pc_url: adminReviewUrl,
          ios_url: adminReviewUrl,
          android_url: adminReviewUrl,
        },
      ],
    },
    {
      tag: "div",
      text: {
        tag: "plain_text",
        content: `提交时间：${fullTime} · 仅平台管理员可审批发码`,
        text_size: "notation",
        text_color: "grey",
      },
    },
  );

  return {
    msg_type: "interactive",
    card: {
      schema: "2.0",
      config: {
        update_multi: true,
      },
      header: {
        template: "orange",
        padding: "12px 16px 12px 16px",
        title: {
          tag: "plain_text",
          content: "新客户申请开通 Roll",
        },
        subtitle: {
          tag: "plain_text",
          content: `${sourceLabel} · ${shortTime}`,
        },
        text_tag_list: headerTags,
      },
      body: {
        direction: "vertical",
        padding: "14px 16px 14px 16px",
        vertical_spacing: "12px",
        elements: bodyElements,
      },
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
