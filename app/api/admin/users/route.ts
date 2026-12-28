import type { NextRequest } from "next/server";
import { z } from "zod";

import { requireAdminRequest } from "@/lib/auth/admin-request";
import { ROLL_USER_ROLES, ROLL_USER_STATUSES } from "@/lib/auth/identifier";
import { listAdminUsers, listAdminUsersPage } from "@/lib/db/admin-users";
import { hasPaginationQuery, parsePaginationParams } from "@/lib/http/pagination";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RoleFilterSchema = z.enum(ROLL_USER_ROLES);
const StatusFilterSchema = z.enum([...ROLL_USER_STATUSES, "pending_setup"]);

export async function GET(request: NextRequest) {
  try {
    await requireAdminRequest(request);
    const params = request.nextUrl.searchParams;
    const q = params.get("q")?.trim() || undefined;
    const rawRole = params.get("role")?.trim();
    const rawStatus = params.get("status")?.trim();

    const role = rawRole && rawRole !== "all" ? RoleFilterSchema.parse(rawRole) : undefined;
    const status =
      rawStatus && rawStatus !== "all" ? StatusFilterSchema.parse(rawStatus) : undefined;

    if (hasPaginationQuery(params)) {
      const { page, pageSize } = parsePaginationParams(params);
      const result = await listAdminUsersPage({ q, role, status, page, pageSize });
      return jsonOk(result, { headers: { "Cache-Control": "no-store" } });
    }

    const users = await listAdminUsers({ q, role, status });
    return jsonOk({ users }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
