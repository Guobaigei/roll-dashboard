import type { NextRequest } from "next/server";

import { requireAdminRequest } from "@/lib/auth/admin-request";
import { revokeInvitation } from "@/lib/db/invitations";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    await requireAdminRequest(request, {
      requireSameOriginForCookie: true,
    });
    const { id } = await context.params;
    const invitation = await revokeInvitation(id);
    return jsonOk({ invitation }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
