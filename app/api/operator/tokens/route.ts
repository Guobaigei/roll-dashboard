import type { NextRequest } from "next/server";

import { requireCurrentUser } from "@/lib/auth/current-user";
import {
  createOperatorUserClientToken,
  toSafeClientToken,
} from "@/lib/db/operator-user-client-tokens";
import { handleRouteError, jsonOk } from "@/lib/http/responses";
import { getClientTokenInfo } from "@/lib/operator/client-access";
import { requestTokenId } from "@/lib/operator/request-token-id";
import { AddClientTokenSchema } from "@/lib/operator/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const user = await requireCurrentUser();
    const tokenId = request.nextUrl.searchParams.has("tokenId")
      ? requestTokenId(request)
      : undefined;
    const clientTokens = await getClientTokenInfo(user.id, tokenId);

    return jsonOk({ clientTokens });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireCurrentUser();
    const body = AddClientTokenSchema.parse(await request.json());
    const clientToken = await createOperatorUserClientToken({
      userId: user.id,
      clientToken: body.clientToken,
      clientTokenLabel: body.clientTokenLabel,
    });

    return jsonOk({ clientToken: toSafeClientToken(clientToken) }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
