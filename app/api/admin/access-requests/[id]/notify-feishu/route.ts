import type { NextRequest } from "next/server";

import { requireAdminRequest } from "@/lib/auth/admin-request";
import {
  getAdminAccessRequestById,
  recordAccessRequestFeishuResult,
} from "@/lib/db/access-requests";
import { handleRouteError, jsonOk } from "@/lib/http/responses";
import { sendAccessRequestFeishuAlert } from "@/lib/notifications/feishu-webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    await requireAdminRequest(request, {
      requireSameOriginForCookie: true,
    });
    const { id } = await context.params;
    const record = await getAdminAccessRequestById(id);

    const notifyResult = await sendAccessRequestFeishuAlert({
      id: record.id,
      name: record.name,
      phone: record.phone,
      company: record.company,
      wechatId: record.wechatId,
      note: record.note,
      source: record.source,
      submissionCount: record.submissionCount,
      createdAt: record.createdAt,
      existingUserDisplayName: record.existingUser?.displayName ?? null,
    });

    await recordAccessRequestFeishuResult(record.id, notifyResult);
    const updated = await getAdminAccessRequestById(record.id);

    return jsonOk(
      {
        notified: notifyResult.ok,
        error: notifyResult.ok ? null : notifyResult.error,
        request: updated,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
