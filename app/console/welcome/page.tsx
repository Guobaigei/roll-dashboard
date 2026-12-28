import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { ConsoleWelcomeGuide } from "@/components/console/ConsoleWelcomeGuide";
import { getCurrentUser } from "@/lib/auth/current-user";
import {
  CONSOLE_ONBOARDED_COOKIE_NAME,
  hasUserCompletedOnboarding,
} from "@/lib/console/onboarding";
import { getConsoleOnboardingSummary } from "@/lib/console/onboarding-server";

export const dynamic = "force-dynamic";

export default async function ConsoleWelcomePage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const [summary, cookieStore] = await Promise.all([getConsoleOnboardingSummary(user), cookies()]);
  const isReturningVisit = hasUserCompletedOnboarding(
    cookieStore.get(CONSOLE_ONBOARDED_COOKIE_NAME)?.value,
    user.id,
  );

  return <ConsoleWelcomeGuide initialSummary={summary} isReturningVisit={isReturningVisit} />;
}
