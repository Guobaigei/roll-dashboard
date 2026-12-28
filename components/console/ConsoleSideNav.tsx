"use client";

import { Building2, Laptop, Settings } from "lucide-react";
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

export function ConsoleSideNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();

  return (
    <nav aria-label="控制台导航" className="console-nav">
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
    </nav>
  );
}
