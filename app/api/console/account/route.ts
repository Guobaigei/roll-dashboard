import type { NextRequest } from "next/server";
import { z } from "zod";

import { authenticateRequest, parseJsonBody } from "@/lib/auth/request-auth";
import { OptionalEmailSchema, OptionalPhoneSchema } from "@/lib/auth/schemas";
import { toSafeRollUser, updateRollUserAccount } from "@/lib/db/roll-users";
import { handleRouteError, jsonOk } from "@/lib/http/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OptionalTrimmedSchema = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value ? value : undefined));

const UpdateConsoleAccountSchema = z
  .object({
    displayName: OptionalTrimmedSchema,
    phone: OptionalPhoneSchema,
    email: OptionalEmailSchema,
    bossPlatform: z.literal("zhipin").default("zhipin"),
    bossUsername: OptionalTrimmedSchema,
  })
  .strict();

export async function GET(request: NextRequest) {
  try {
    const { user } = await authenticateRequest(request);
    return jsonOk({ user: toSafeRollUser(user) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { user: currentUser } = await authenticateRequest(request, {
      requireSameOriginForCookie: true,
    });
    const body = UpdateConsoleAccountSchema.parse(await parseJsonBody(request));
    const user = await updateRollUserAccount(currentUser.id, {
      displayName: body.displayName,
      phone: body.phone,
      email: body.email,
      bossPlatform: body.bossPlatform,
      bossUsername: body.bossUsername,
    });

    return jsonOk({ user: toSafeRollUser(user) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
