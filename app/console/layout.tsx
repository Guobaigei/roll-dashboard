import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { ConsoleShell } from "@/components/console/ConsoleShell";
import { getCurrentUser } from "@/lib/auth/current-user";
import { toSafeUser } from "@/lib/db/operator-users";

export const dynamic = "force-dynamic";

export default async function ConsoleLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  return <ConsoleShell user={toSafeUser(user)}>{children}</ConsoleShell>;
}
