import type { RollUserRole } from "@/lib/auth/identifier";

export const CONSOLE_ONBOARDED_COOKIE_NAME = "roll_console_onboarded";
export const CONSOLE_ONBOARDED_STORAGE_KEY = "roll_console_onboarded_v1";
const MAX_TRACKED_USERS = 10;

export type ConsoleOnboardingSummary = {
  role: RollUserRole;
  defaultWorkspaceHref: string;
  defaultWorkspaceLabel: string;
  user: {
    id: string;
    displayName: string;
    hasPhone: boolean;
    hasEmail: boolean;
    maskedIdentifier: string;
  };
  tenants: {
    grantedCount: number;
    canReadConfig: boolean;
    canReadPolicy: boolean;
    firstTenant: {
      tenantId: string;
      displayName: string;
    } | null;
  };
  devices: {
    pairedCount: number;
    pendingCount: number;
  };
  sessions: {
    activeTotal: number;
    hasCliOrDesktop: boolean;
  };
  admin: {
    activeUserCount: number;
    pendingSetupUserCount: number;
    activeInvitationCount: number;
    activeGrantCount: number;
  } | null;
};

export function resolveDefaultWorkspace(
  role: RollUserRole,
  grantedTenantCount: number,
): { href: string; label: string } {
  if (grantedTenantCount > 0) {
    return { href: "/console/tenants", label: "我的租户" };
  }
  if (role === "admin") {
    return { href: "/console/admin/users", label: "用户管理" };
  }
  return { href: "/console/devices", label: "我的设备" };
}

export function userOnboardingToken(userId: string): string {
  return userId.replaceAll("-", "").slice(0, 12);
}

export function parseOnboardedUserTokens(rawValue: string | null | undefined): string[] {
  if (!rawValue) return [];
  return rawValue
    .split(",")
    .map((part) => part.trim())
    .filter((part) => /^[a-z0-9_-]{8,24}$/i.test(part));
}

export function hasUserCompletedOnboarding(
  rawCookieValue: string | null | undefined,
  userId: string,
): boolean {
  const token = userOnboardingToken(userId);
  return parseOnboardedUserTokens(rawCookieValue).includes(token);
}

export function appendOnboardedUserToken(
  rawCookieValue: string | null | undefined,
  userId: string,
): string {
  const token = userOnboardingToken(userId);
  const existing = parseOnboardedUserTokens(rawCookieValue).filter((item) => item !== token);
  return [token, ...existing].slice(0, MAX_TRACKED_USERS).join(",");
}

export function markOnboardingCompletedInBrowser(userId: string): void {
  if (typeof document === "undefined") return;

  const cookieEntry = document.cookie
    .split(";")
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${CONSOLE_ONBOARDED_COOKIE_NAME}=`));
  let currentValue = "";
  if (cookieEntry) {
    const raw = cookieEntry.slice(CONSOLE_ONBOARDED_COOKIE_NAME.length + 1);
    try {
      currentValue = decodeURIComponent(raw);
    } catch {
      currentValue = raw;
    }
  }
  const nextValue = appendOnboardedUserToken(currentValue, userId);

  const secureFlag = window.location.protocol === "https:" ? "; Secure" : "";
  // biome-ignore lint/suspicious/noDocumentCookie: lightweight non-sensitive UX flag read by Next.js server redirect
  document.cookie = `${CONSOLE_ONBOARDED_COOKIE_NAME}=${encodeURIComponent(nextValue)}; Path=/; Max-Age=31536000; SameSite=Lax${secureFlag}`;

  try {
    window.localStorage.setItem(CONSOLE_ONBOARDED_STORAGE_KEY, nextValue);
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}
