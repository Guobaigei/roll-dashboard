"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  CONSOLE_THEME_STORAGE_KEY,
  type ConsoleThemePreference,
  computeQuickTogglePreference,
  parseConsoleThemePreference,
  persistConsoleThemePreference,
  type ResolvedConsoleTheme,
  resolveConsoleTheme,
} from "@/lib/console/theme";

type ConsoleThemeContextValue = {
  preference: ConsoleThemePreference;
  systemTheme: ResolvedConsoleTheme;
  resolvedTheme: ResolvedConsoleTheme;
  mounted: boolean;
  setPreference: (next: ConsoleThemePreference) => void;
  toggleQuick: () => void;
};

const ConsoleThemeContext = createContext<ConsoleThemeContextValue | null>(null);

export function ConsoleThemeProvider({
  initialPreference,
  children,
}: {
  initialPreference: ConsoleThemePreference;
  children: ReactNode;
}) {
  const [preference, setPreferenceState] = useState<ConsoleThemePreference>(initialPreference);
  const [systemTheme, setSystemTheme] = useState<ResolvedConsoleTheme>("dark");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const syncSystemTheme = () => {
      setSystemTheme(media.matches ? "dark" : "light");
    };
    syncSystemTheme();
    setMounted(true);

    const handleMediaChange = (event: MediaQueryListEvent) => {
      setSystemTheme(event.matches ? "dark" : "light");
    };
    media.addEventListener("change", handleMediaChange);

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== CONSOLE_THEME_STORAGE_KEY) return;
      setPreferenceState(parseConsoleThemePreference(event.newValue));
    };
    window.addEventListener("storage", handleStorage);

    return () => {
      media.removeEventListener("change", handleMediaChange);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const setPreference = useCallback((next: ConsoleThemePreference) => {
    setPreferenceState(next);
    persistConsoleThemePreference(next);
  }, []);

  const toggleQuick = useCallback(() => {
    const next = computeQuickTogglePreference(preference, systemTheme);
    setPreferenceState(next);
    persistConsoleThemePreference(next);
  }, [preference, systemTheme]);

  const resolvedTheme = resolveConsoleTheme(preference, systemTheme);

  const value = useMemo<ConsoleThemeContextValue>(
    () => ({
      preference,
      systemTheme,
      resolvedTheme,
      mounted,
      setPreference,
      toggleQuick,
    }),
    [preference, systemTheme, resolvedTheme, mounted, setPreference, toggleQuick],
  );

  return <ConsoleThemeContext.Provider value={value}>{children}</ConsoleThemeContext.Provider>;
}

export function useConsoleTheme(): ConsoleThemeContextValue {
  const ctx = useContext(ConsoleThemeContext);
  if (!ctx) {
    throw new Error("useConsoleTheme must be used within ConsoleThemeProvider");
  }
  return ctx;
}
