import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth/current-user";
import {
  CONSOLE_ONBOARDED_COOKIE_NAME,
  hasUserCompletedOnboarding,
  resolveDefaultWorkspace,
} from "@/lib/console/onboarding";
import { getEffectiveReplyAuthorityGrantForUser } from "@/lib/db/reply-authority-grants";

export const dynamic = "force-dynamic";

export default async function ConsoleIndexPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const cookieStore = await cookies();
  const onboardedCookie = cookieStore.get(CONSOLE_ONBOARDED_COOKIE_NAME)?.value;
  if (!hasUserCompletedOnboarding(onboardedCookie, user.id)) {
    redirect("/console/welcome");
  }

  const grant = await getEffectiveReplyAuthorityGrantForUser(user.id);
  const destination = resolveDefaultWorkspace(user.role, grant.tenantIds.length);
  redirect(destination.href);
}
