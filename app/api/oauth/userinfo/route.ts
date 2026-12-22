import { type NextRequest, NextResponse } from "next/server";

import { requireBearerUser } from "@/lib/auth/current-user";
import { toOAuthUserInfo } from "@/lib/db/roll-users";
import { handleRouteError } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { user } = await requireBearerUser(request);
    return NextResponse.json(
      { user: toOAuthUserInfo(user) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
