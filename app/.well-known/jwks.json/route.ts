import { NextResponse } from "next/server";

import { getJwksDocument } from "@/lib/auth/jwt";
import { handleRouteError } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const jwks = await getJwksDocument();
    return NextResponse.json(jwks, {
      headers: {
        "Cache-Control": "public, max-age=300",
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
