import { requireAdminUser } from "@/lib/auth/current-user";
import { revokeInvitation } from "@/lib/db/invitations";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await requireAdminUser();
    const { id } = await context.params;
    const invitation = await revokeInvitation(id);
    return jsonOk({ invitation }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
