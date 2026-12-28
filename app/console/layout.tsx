import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { ConsoleShell } from "@/components/console/ConsoleShell";
import { ConsoleThemeProvider } from "@/components/console/ConsoleThemeProvider";
import { getCurrentUser } from "@/lib/auth/current-user";
import { CONSOLE_THEME_COOKIE_NAME, parseConsoleThemePreference } from "@/lib/console/theme";
import { toSafeUser } from "@/lib/db/operator-users";

export const dynamic = "force-dynamic";

export default async function ConsoleLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const cookieStore = await cookies();
  const initialTheme = parseConsoleThemePreference(
    cookieStore.get(CONSOLE_THEME_COOKIE_NAME)?.value,
  );

  return (
    <ConsoleThemeProvider initialPreference={initialTheme}>
      <ConsoleShell user={toSafeUser(user)}>{children}</ConsoleShell>
    </ConsoleThemeProvider>
  );
}
