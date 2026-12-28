"use client";

import { ChevronRight, ExternalLink, LogOut, Menu, Moon, Sun } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";

import { ConsoleSideNav } from "@/components/console/ConsoleSideNav";
import { useConsoleTheme } from "@/components/console/ConsoleThemeProvider";
import { ConsoleButton } from "@/components/console/ui/ConsoleButton";
import { ConsoleDrawer } from "@/components/console/ui/ConsoleDrawer";
import { ConsoleToaster, consoleToast } from "@/components/console/ui/ConsoleToast";
import type { SafeOperatorUser } from "@/lib/db/operator-users";
import { formatRoleLabel } from "@/lib/format/console-labels";

function avatarInitial(displayName: string): string {
  const trimmed = displayName.trim();
  if (!trimmed) return "R";
  return Array.from(trimmed)[0]?.toUpperCase() ?? "R";
}

export function ConsoleShell({ children, user }: { children: ReactNode; user: SafeOperatorUser }) {
  const router = useRouter();
  const { preference, resolvedTheme, mounted, toggleQuick } = useConsoleTheme();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const primaryContact = user.maskedPhone ?? user.maskedEmail ?? "统一账号";
  const roleLabel = formatRoleLabel(user.role);
  const toggleLabel = mounted
    ? resolvedTheme === "dark"
      ? "切换到浅色模式"
      : "切换到深色模式"
    : "切换深浅外观";

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) {
        consoleToast.error("退出登录失败，请重试");
        setLoggingOut(false);
        return;
      }
      router.replace("/login");
      router.refresh();
    } catch {
      consoleToast.error("退出登录失败，请重试");
      setLoggingOut(false);
    }
  }

  return (
    <div className="console-root" data-console-theme={preference}>
      <ConsoleToaster />

      <header className="console-topbar">
        <div className="console-topbar-left">
          <ConsoleButton
            aria-label="打开导航菜单"
            className="console-mobile-menu-btn"
            onClick={() => setMobileNavOpen(true)}
            size="icon"
            variant="ghost"
          >
            <Menu size={18} />
          </ConsoleButton>
          <Link className="console-brand" href="/console">
            <span className="brand-mark">R</span>
            <span>Roll</span>
            <span className="console-brand-sub">Console</span>
          </Link>
        </div>

        <div className="console-topbar-right">
          <ConsoleButton
            aria-label={toggleLabel}
            className="console-theme-toggle-btn"
            onClick={toggleQuick}
            size="icon"
            title={toggleLabel}
            variant="ghost"
          >
            <span aria-hidden="true" className="console-theme-icon-sun">
              <Sun size={16} />
            </span>
            <span aria-hidden="true" className="console-theme-icon-moon">
              <Moon size={16} />
            </span>
          </ConsoleButton>
          <Link
            className="console-btn console-home-link"
            data-size="sm"
            data-variant="ghost"
            href="/"
          >
            <span>官网</span>
            <ExternalLink size={13} />
          </Link>
          <ConsoleButton disabled={loggingOut} onClick={handleLogout} size="sm" variant="ghost">
            <LogOut size={14} />
            {loggingOut ? "退出中" : "退出"}
          </ConsoleButton>
        </div>
      </header>

      <ConsoleDrawer
        description={`${roleLabel} · ${primaryContact}`}
        onOpenChange={setMobileNavOpen}
        open={mobileNavOpen}
        side="left"
        size="sm"
        title={user.displayName}
      >
        <ConsoleSideNav
          isAdmin={user.role === "admin"}
          onNavigate={() => setMobileNavOpen(false)}
        />
      </ConsoleDrawer>

      <div className="console-frame">
        <aside className="console-sidebar">
          <Link
            className="console-identity-card"
            href="/console/account"
            title="前往账号与安全设置"
          >
            <span className="console-identity-avatar" aria-hidden="true">
              {avatarInitial(user.displayName)}
            </span>
            <div className="console-identity-meta">
              <strong>{user.displayName}</strong>
              <small>
                {roleLabel} · {primaryContact}
              </small>
            </div>
            <ChevronRight aria-hidden="true" className="console-identity-chevron" size={14} />
          </Link>
          <ConsoleSideNav isAdmin={user.role === "admin"} />
        </aside>

        <main className="console-main">{children}</main>
      </div>
    </div>
  );
}
