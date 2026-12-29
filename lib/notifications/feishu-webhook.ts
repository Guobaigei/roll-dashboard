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

const FEISHU_OPEN_API_BASE = "https://open.feishu.cn";
const FEISHU_REQUEST_TIMEOUT_MS = 5000;
const FEISHU_TOKEN_REFRESH_BUFFER_MS = 5 * 60 * 1000;
const FEISHU_OPEN_ID_PATTERN = /^ou_[A-Za-z0-9]+$/;
const FEISHU_CHAT_ID_PATTERN = /^oc_[A-Za-z0-9]+$/;
const FEISHU_INVALID_TOKEN_CODES = new Set([99991661, 99991663, 99991664, 99991668]);

type CachedTenantToken = {
  appId: string;
  token: string;
  expiresAtMs: number;
};

let cachedTenantToken: CachedTenantToken | null = null;
let inFlightTenantTokenPromise: Promise<string> | null = null;

export function clearFeishuTenantTokenCacheForTests(): void {
  cachedTenantToken = null;
  inFlightTenantTokenPromise = null;
}

/**
 * Parse comma/whitespace-separated Feishu `open_id` values (`ou_...`).
 * Non-open_id inputs (such as emails, employee IDs, or `all`) are strictly ignored.
 */
export function parseFeishuMentionOpenIds(raw: string | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const valid: string[] = [];
  for (const part of raw.split(/[\s,]+/)) {
    const trimmed = part.trim();
    if (trimmed && FEISHU_OPEN_ID_PATTERN.test(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      valid.push(trimmed);
    }
  }
  return valid;
}

export type BuildFeishuCardOptions = {
  mentionOpenIds?: string[];
};

export function buildAccessRequestFeishuCard(
  payload: FeishuAccessRequestPayload,
  adminReviewUrl: string,
  options?: BuildFeishuCardOptions,
) {
  const sourceLabel = formatAccessRequestSource(payload.source);
  const shortTime = formatBeijingTime(payload.createdAt, true);
  const fullTime = formatBeijingTime(payload.createdAt, false);
  const displayName = sanitizePlainText(payload.name, true);
  const displayCompany = sanitizePlainText(payload.company, true);
  const displayPhone = formatDisplayPhone(payload.phone);
  const displayWechat = payload.wechatId ? sanitizePlainText(payload.wechatId, true) : null;
  const validatedMentionIds = parseFeishuMentionOpenIds(options?.mentionOpenIds?.join(","));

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
  // blocks (zero `lark_md` / `markdown` interpolation), preventing `<at id=all>` or link injection.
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

  // Dedicated server-controlled markdown block strictly limited to validated `ou_...` open_ids.
  if (validatedMentionIds.length > 0) {
    bodyElements.push({
      tag: "markdown",
      content: `@管理员：${validatedMentionIds.map((id) => `<at id="${id}"></at>`).join(" ")}`,
    });
  }

  bodyElements.push(
    { tag: "hr" },
    {
      tag: "button",
      type: "primary_filled",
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

async function fetchFeishuTenantAccessToken(
  appId: string,
  appSecret: string,
  forceRefresh = false,
): Promise<string> {
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedTenantToken &&
    cachedTenantToken.appId === appId &&
    cachedTenantToken.expiresAtMs > now
  ) {
    return cachedTenantToken.token;
  }

  if (!forceRefresh && inFlightTenantTokenPromise) {
    return inFlightTenantTokenPromise;
  }

  const requestPromise = (async () => {
    const response = await fetch(
      `${FEISHU_OPEN_API_BASE}/open-apis/auth/v3/tenant_access_token/internal`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({
          app_id: appId,
          app_secret: appSecret,
        }),
        signal: AbortSignal.timeout(FEISHU_REQUEST_TIMEOUT_MS),
      },
    );

    const text = await response.text();
    if (!response.ok) {
      throw new Error(`飞书应用鉴权接口返回 HTTP ${response.status}`);
    }

    const parsed = JSON.parse(text) as {
      code?: number;
      msg?: string;
      tenant_access_token?: string;
      expire?: number;
    };

    if ((parsed.code ?? 0) !== 0 || !parsed.tenant_access_token) {
      throw new Error(parsed.msg || `飞书应用鉴权失败（错误码 ${parsed.code ?? "unknown"}）`);
    }

    const ttlMs = Math.max(60, parsed.expire ?? 7200) * 1000;
    cachedTenantToken = {
      appId,
      token: parsed.tenant_access_token,
      expiresAtMs: Date.now() + Math.max(30_000, ttlMs - FEISHU_TOKEN_REFRESH_BUFFER_MS),
    };
    return parsed.tenant_access_token;
  })();

  inFlightTenantTokenPromise = requestPromise;
  try {
    return await requestPromise;
  } finally {
    if (inFlightTenantTokenPromise === requestPromise) {
      inFlightTenantTokenPromise = null;
    }
  }
}

async function sendViaFeishuAppBot(input: {
  appId: string;
  appSecret: string;
  chatId: string;
  mentionOpenIds: string[];
  payload: FeishuAccessRequestPayload;
  adminReviewUrl: string;
}): Promise<FeishuNotifyResult> {
  if (!FEISHU_CHAT_ID_PATTERN.test(input.chatId)) {
    return {
      ok: false,
      error: "FEISHU_CHAT_ID 格式无效（应为 oc_ 开头的飞书群 ID）",
    };
  }

  const { card } = buildAccessRequestFeishuCard(input.payload, input.adminReviewUrl, {
    mentionOpenIds: input.mentionOpenIds,
  });
  const messageBody = JSON.stringify({
    receive_id: input.chatId,
    msg_type: "interactive",
    content: JSON.stringify(card),
  });

  const postMessage = async (token: string) => {
    const response = await fetch(
      `${FEISHU_OPEN_API_BASE}/open-apis/im/v1/messages?receive_id_type=chat_id`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          Authorization: `Bearer ${token}`,
        },
        body: messageBody,
        signal: AbortSignal.timeout(FEISHU_REQUEST_TIMEOUT_MS),
      },
    );
    const text = await response.text();
    let parsed: { code?: number; msg?: string } | null = null;
    try {
      parsed = JSON.parse(text) as { code?: number; msg?: string };
    } catch {
      parsed = null;
    }
    return { response, parsed };
  };

  try {
    let token = await fetchFeishuTenantAccessToken(input.appId, input.appSecret);
    let { response, parsed } = await postMessage(token);

    if (
      response.status === 401 ||
      (parsed?.code !== undefined && FEISHU_INVALID_TOKEN_CODES.has(parsed.code))
    ) {
      cachedTenantToken = null;
      token = await fetchFeishuTenantAccessToken(input.appId, input.appSecret, true);
      ({ response, parsed } = await postMessage(token));
    }

    if (!response.ok) {
      const detail = parsed?.msg ? `：${parsed.msg}` : "";
      return {
        ok: false,
        error: `飞书应用发消息接口返回 HTTP ${response.status}${detail}`,
      };
    }

    const code = parsed?.code ?? 0;
    if (code !== 0) {
      return {
        ok: false,
        error: parsed?.msg || `飞书应用发消息失败（错误码 ${code}）`,
      };
    }

    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "飞书应用消息发送网络请求失败",
    };
  }
}

async function sendViaFeishuWebhook(input: {
  webhookUrl: string;
  secret?: string;
  payload: FeishuAccessRequestPayload;
  adminReviewUrl: string;
}): Promise<FeishuNotifyResult> {
  // Custom group webhooks cannot resolve cross-app `open_id` values reliably;
  // omit mentionOpenIds in webhook mode.
  const body: Record<string, unknown> = buildAccessRequestFeishuCard(
    input.payload,
    input.adminReviewUrl,
  );

  if (input.secret) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    body.timestamp = timestamp;
    body.sign = computeFeishuWebhookSign(timestamp, input.secret);
  }

  try {
    const response = await fetch(input.webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(FEISHU_REQUEST_TIMEOUT_MS),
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

export async function sendAccessRequestFeishuAlert(
  payload: FeishuAccessRequestPayload,
): Promise<FeishuNotifyResult> {
  const adminReviewUrl = buildAdminAccessRequestUrl(payload.id);

  const appId = process.env.FEISHU_APP_ID?.trim();
  const appSecret = process.env.FEISHU_APP_SECRET?.trim();
  const chatId = process.env.FEISHU_CHAT_ID?.trim();
  const hasAnyAppConfig = Boolean(appId || appSecret || chatId);

  if (hasAnyAppConfig) {
    const missing: string[] = [];
    if (!appId) missing.push("FEISHU_APP_ID");
    if (!appSecret) missing.push("FEISHU_APP_SECRET");
    if (!chatId) missing.push("FEISHU_CHAT_ID");
    if (missing.length > 0) {
      return {
        ok: false,
        error: `飞书自建应用配置不完整，缺少：${missing.join("、")}`,
      };
    }

    return sendViaFeishuAppBot({
      appId: appId as string,
      appSecret: appSecret as string,
      chatId: chatId as string,
      mentionOpenIds: parseFeishuMentionOpenIds(process.env.FEISHU_MENTION_OPEN_IDS),
      payload,
      adminReviewUrl,
    });
  }

  const webhookUrl = process.env.FEISHU_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    return {
      ok: false,
      skipped: true,
      error: "未配置飞书通知渠道（FEISHU_APP_ID / FEISHU_WEBHOOK_URL）",
    };
  }

  return sendViaFeishuWebhook({
    webhookUrl,
    secret: process.env.FEISHU_WEBHOOK_SECRET?.trim() || undefined,
    payload,
    adminReviewUrl,
  });
}
