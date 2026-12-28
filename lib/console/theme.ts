export type ConsoleThemePreference = "system" | "light" | "dark";
export type ResolvedConsoleTheme = "light" | "dark";

export const CONSOLE_THEME_COOKIE_NAME = "roll_console_theme";
export const CONSOLE_THEME_STORAGE_KEY = "roll_console_theme_v1";

export function parseConsoleThemePreference(
  raw: string | null | undefined,
): ConsoleThemePreference {
  if (raw === "light" || raw === "dark") {
    return raw;
  }
  return "system";
}

export function resolveConsoleTheme(
  preference: ConsoleThemePreference,
  systemTheme: ResolvedConsoleTheme,
): ResolvedConsoleTheme {
  if (preference === "light" || preference === "dark") {
    return preference;
  }
  return systemTheme;
}

/**
 * Computes the next theme preference for a compact two-state quick toggle:
 * switches to the opposite of the currently rendered scheme, and returns to
 * "system" when that opposite matches the OS preference so users aren't
 * silently pinned against future OS theme changes.
 */
export function computeQuickTogglePreference(
  currentPreference: ConsoleThemePreference,
  systemTheme: ResolvedConsoleTheme,
): ConsoleThemePreference {
  const rendered = resolveConsoleTheme(currentPreference, systemTheme);
  const target: ResolvedConsoleTheme = rendered === "dark" ? "light" : "dark";
  return target === systemTheme ? "system" : target;
}

export function persistConsoleThemePreference(preference: ConsoleThemePreference): void {
  if (typeof document !== "undefined") {
    const secureFlag = window.location.protocol === "https:" ? "; Secure" : "";
    if (preference === "system") {
      // biome-ignore lint/suspicious/noDocumentCookie: lightweight non-sensitive theme cookie for SSR zero-FOUC
      document.cookie = `${CONSOLE_THEME_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax${secureFlag}`;
    } else {
      // biome-ignore lint/suspicious/noDocumentCookie: lightweight non-sensitive theme cookie for SSR zero-FOUC
      document.cookie = `${CONSOLE_THEME_COOKIE_NAME}=${preference}; Path=/; Max-Age=31536000; SameSite=Lax${secureFlag}`;
    }
  }

  try {
    if (preference === "system") {
      window.localStorage.removeItem(CONSOLE_THEME_STORAGE_KEY);
    } else {
      window.localStorage.setItem(CONSOLE_THEME_STORAGE_KEY, preference);
    }
  } catch {
    // Ignore storage quota or private-mode restrictions; theme still applies in memory.
  }
}
