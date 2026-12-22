import type { NextRequest } from "next/server";

import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { authenticateRequest, parseOptionalJsonBody } from "@/lib/auth/request-auth";
import { issueCompanionEnrollmentForUser } from "@/lib/db/companion-workspaces";
import { handleRouteError, jsonOk } from "@/lib/http/responses";
import { CreateCompanionEnrollmentSchema } from "@/lib/relay/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const { user } = await authenticateRequest(request, {
      requireSameOriginForCookie: true,
    });

    enforceRateLimit({
      key: `companion-enroll:${user.id}`,
      limit: 10,
      windowMs: 60_000,
      message: "申请设备配对过于频繁，请 1 分钟后再试",
    });

    const body = CreateCompanionEnrollmentSchema.parse(await parseOptionalJsonBody(request));
    const result = await issueCompanionEnrollmentForUser({
      userId: user.id,
      deviceName: body.deviceName,
      workspacePath: body.workspacePath,
      platform: body.platform,
    });

    return jsonOk(result, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
