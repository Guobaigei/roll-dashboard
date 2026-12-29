import type { NextRequest } from "next/server";

import { CreateAccessRequestSchema } from "@/lib/access-requests/schemas";
import { maskPhone } from "@/lib/auth/identifier";
import { enforceRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import { parseJsonBody } from "@/lib/auth/request-auth";
import { recordAccessRequestFeishuResult, submitAccessRequest } from "@/lib/db/access-requests";
import { handleRouteError, jsonOk } from "@/lib/http/responses";
import { sendAccessRequestFeishuAlert } from "@/lib/notifications/feishu-webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    enforceRateLimit({
      key: `access-request:ip:${ip}`,
      limit: 12,
      windowMs: 10 * 60 * 1000,
      message: "提交过于频繁，请 10 分钟后再试",
    });

    const parsed = CreateAccessRequestSchema.parse(await parseJsonBody(request));

    // Silent honeypot drop for automated spam bots
    if (parsed.website && parsed.website.trim().length > 0) {
      return jsonOk(
        {
          ok: true,
          maskedPhone: maskPhone(parsed.phone) ?? parsed.phone,
          deduplicated: false,
        },
        { status: 201, headers: { "Cache-Control": "no-store" } },
      );
    }

    enforceRateLimit({
      key: `access-request:phone:${parsed.phone}`,
      limit: 5,
      windowMs: 10 * 60 * 1000,
      message: "该手机号提交过于频繁，请稍后再试或等待顾问联系",
    });

    const submission = await submitAccessRequest({
      phone: parsed.phone,
      name: parsed.name,
      company: parsed.company,
      wechatId: parsed.wechatId,
      note: parsed.note,
      source: parsed.source,
    });

    if (submission.shouldNotifyFeishu) {
      const feishuResult = await sendAccessRequestFeishuAlert({
        id: submission.request.id,
        name: submission.request.name,
        phone: submission.request.phone,
        company: submission.request.company,
        wechatId: submission.request.wechatId,
        note: submission.request.note,
        source: submission.request.source,
        submissionCount: submission.request.submissionCount,
        createdAt: submission.request.createdAt,
        existingUserDisplayName: submission.existingUserDisplayName,
      });

      try {
        await recordAccessRequestFeishuResult(submission.request.id, feishuResult);
      } catch {
        // Never fail customer intake if tracking the notification status errors
      }
    }

    return jsonOk(
      {
        ok: true,
        requestId: submission.request.id,
        maskedPhone: submission.request.maskedPhone,
        deduplicated: submission.deduplicated,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
