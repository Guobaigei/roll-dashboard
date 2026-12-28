import type { NextRequest } from "next/server";
import { z } from "zod";

import { requireAdminRequest } from "@/lib/auth/admin-request";
import { getAuthIssuer } from "@/lib/auth/jwt";
import { parseJsonBody } from "@/lib/auth/request-auth";
import { CreateInvitationSchema } from "@/lib/auth/schemas";
import { createInvitation, listInvitations, listInvitationsPage } from "@/lib/db/invitations";
import { hasPaginationQuery, parsePaginationParams } from "@/lib/http/pagination";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const InvitationStatusQuerySchema = z.enum(["all", "active", "inactive"]);

export async function GET(request: NextRequest) {
  try {
    await requireAdminRequest(request);
    const params = request.nextUrl.searchParams;
    const q = params.get("q")?.trim() || undefined;
    const rawStatus = params.get("status")?.trim();
    const status = rawStatus ? InvitationStatusQuerySchema.parse(rawStatus) : "all";

    if (hasPaginationQuery(params) || q || rawStatus) {
      const { page, pageSize } = parsePaginationParams(params);
      const result = await listInvitationsPage({ status, q, page, pageSize });
      return jsonOk(result, { headers: { "Cache-Control": "no-store" } });
    }

    const invitations = await listInvitations();
    return jsonOk({ invitations }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requireAdminRequest(request, {
      requireSameOriginForCookie: true,
    });
    const body = CreateInvitationSchema.parse(await parseJsonBody(request));
    const { invitation, inviteCode } = await createInvitation({
      createdByUserId: admin.id,
      role: body.role,
      boundPhone: body.boundPhone,
      boundEmail: body.boundEmail,
      note: body.note,
      maxUses: body.maxUses,
      expiresInDays: body.expiresInDays,
    });

    const issuer = getAuthIssuer();
    return jsonOk(
      {
        invitation,
        inviteCode,
        registerUrl: `${issuer}/register?invite=${encodeURIComponent(inviteCode)}`,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
