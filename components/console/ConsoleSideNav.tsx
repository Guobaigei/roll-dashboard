"use client";

import { Building2, Compass, Laptop, Settings, ShieldCheck, Ticket, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

type NavItem = {
  href: string;
  label: string;
  icon: typeof Building2;
  isActive: (pathname: string) => boolean;
};

const WORKSPACE_NAV_ITEMS: readonly NavItem[] = [
  {
    href: "/console/tenants",
    label: "我的租户",
    icon: Building2,
    isActive: (pathname) => pathname.startsWith("/console/tenants"),
  },
  {
    href: "/console/devices",
    label: "我的设备",
    icon: Laptop,
    isActive: (pathname) => pathname.startsWith("/console/devices"),
  },
  {
    href: "/console/account",
    label: "账号与安全",
    icon: Settings,
    isActive: (pathname) => pathname.startsWith("/console/account"),
  },
];

const ADMIN_NAV_ITEMS: readonly NavItem[] = [
  {
    href: "/console/admin/users",
    label: "用户管理",
    icon: Users,
    isActive: (pathname) => pathname.startsWith("/console/admin/users"),
  },
  {
    href: "/console/admin/invitations",
    label: "邀请码",
    icon: Ticket,
    isActive: (pathname) => pathname.startsWith("/console/admin/invitations"),
  },
  {
    href: "/console/admin/grants",
    label: "租户授权",
    icon: ShieldCheck,
    isActive: (pathname) => pathname.startsWith("/console/admin/grants"),
  },
  {
    href: "/console/admin/devices",
    label: "设备排查",
    icon: Laptop,
    isActive: (pathname) => pathname.startsWith("/console/admin/devices"),
  },
];

export function ConsoleSideNav({
  isAdmin = false,
  onNavigate,
}: {
  isAdmin?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const welcomeActive = pathname.startsWith("/console/welcome");

  return (
    <nav aria-label="控制台导航" className="console-nav">
      <div className="console-nav-main">
        <div className="console-nav-group">
          <p className="console-nav-heading">我的空间</p>
          {WORKSPACE_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.isActive(pathname);

            return (
              <Link
                aria-current={active ? "page" : undefined}
                className="console-nav-link"
                href={item.href}
                key={item.href}
                onClick={onNavigate}
              >
                <Icon size={16} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>

        {isAdmin ? (
          <div className="console-nav-group">
            <p className="console-nav-heading">平台管理</p>
            {ADMIN_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = item.isActive(pathname);

              return (
                <Link
                  aria-current={active ? "page" : undefined}
                  className="console-nav-link"
                  href={item.href}
                  key={item.href}
                  onClick={onNavigate}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        ) : null}
      </div>

      <div className="console-nav-footer">
        <Link
          aria-current={welcomeActive ? "page" : undefined}
          className="console-nav-link console-nav-link-subtle"
          href="/console/welcome"
          onClick={onNavigate}
        >
          <Compass size={15} />
          <span>快速上手</span>
        </Link>
      </div>
    </nav>
  );
}
