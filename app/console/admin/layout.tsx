import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { getCurrentUser } from "@/lib/auth/current-user";
import { resolveDefaultWorkspace } from "@/lib/console/onboarding";
import { getEffectiveReplyAuthorityGrantForUser } from "@/lib/db/reply-authority-grants";

export const dynamic = "force-dynamic";

export default async function ConsoleAdminLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  if (user.role !== "admin") {
    const grant = await getEffectiveReplyAuthorityGrantForUser(user.id);
    const destination = resolveDefaultWorkspace(user.role, grant.tenantIds.length);
    redirect(destination.href);
  }

  return <>{children}</>;
}
