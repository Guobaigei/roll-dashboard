import type { NextRequest } from "next/server";

import { authenticateRequest } from "@/lib/auth/request-auth";
import { getConsoleOnboardingSummary } from "@/lib/console/onboarding-server";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request);
    const summary = await getConsoleOnboardingSummary(auth.user);
    return jsonOk(summary, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
