"use client";

import { KeyRound, LogOut, Menu } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";

import { ConsoleSideNav } from "@/components/console/ConsoleSideNav";
import { ConsoleButton } from "@/components/console/ui/ConsoleButton";
import { ConsoleDrawer } from "@/components/console/ui/ConsoleDrawer";
import { ConsoleBadge, type ConsoleTone } from "@/components/console/ui/ConsoleFeedback";
import { ConsoleToaster, consoleToast } from "@/components/console/ui/ConsoleToast";
import { InteractiveGridBackground } from "@/components/ui/InteractiveGridBackground";
import type { SafeOperatorUser } from "@/lib/db/operator-users";

function roleMeta(role: string): { label: string; tone: ConsoleTone } {
  if (role === "admin") return { label: "管理员", tone: "accent" };
  if (role === "operator") return { label: "运营", tone: "info" };
  return { label: "成员", tone: "neutral" };
}

export function ConsoleShell({ children, user }: { children: ReactNode; user: SafeOperatorUser }) {
  const router = useRouter();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const primaryIdentifier = user.maskedPhone ?? user.maskedEmail ?? user.displayName;
  const role = roleMeta(user.role);
  const bindingLabel = user.bossUsername
    ? `${user.bossPlatform ?? "zhipin"}:${user.bossUsername}`
    : user.maskedEmail && user.maskedPhone
      ? user.maskedEmail
      : `ID:${user.id.slice(0, 8)}`;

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
    <div className="console-root">
      <InteractiveGridBackground />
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
          <Link className="console-brand" href="/">
            <span className="brand-mark">R</span>
            <span>Roll</span>
            <span className="console-brand-sub">Console</span>
          </Link>
        </div>

        <div className="console-topbar-right">
          <div className="console-user-pill" title={user.displayName}>
            <span>{user.displayName}</span>
            <ConsoleBadge tone={role.tone}>{role.label}</ConsoleBadge>
          </div>
          <ConsoleButton disabled={loggingOut} onClick={handleLogout} size="sm" variant="secondary">
            <LogOut size={14} />
            {loggingOut ? "退出中" : "退出"}
          </ConsoleButton>
        </div>
      </header>

      <ConsoleDrawer
        description={primaryIdentifier}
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
          <div className="console-identity-card">
            <span className="console-identity-icon">
              <KeyRound size={16} />
            </span>
            <div className="console-identity-meta">
              <strong>{primaryIdentifier}</strong>
              <small>{bindingLabel}</small>
              <div style={{ marginTop: 4 }}>
                <ConsoleBadge tone={role.tone}>{role.label}</ConsoleBadge>
              </div>
            </div>
          </div>
          <ConsoleSideNav isAdmin={user.role === "admin"} />
        </aside>

        <main className="console-main">{children}</main>
      </div>
    </div>
  );
}
