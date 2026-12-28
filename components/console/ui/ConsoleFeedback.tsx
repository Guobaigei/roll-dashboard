import { AlertTriangle, Info } from "lucide-react";
import type { ReactNode } from "react";

export type ConsoleTone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

export function ConsoleBadge({
  tone = "neutral",
  children,
}: {
  tone?: ConsoleTone;
  children: ReactNode;
}) {
  return (
    <span className="console-badge" data-tone={tone}>
      {children}
    </span>
  );
}

export function ConsoleAlert({
  tone = "info",
  children,
}: {
  tone?: "info" | "warning" | "error";
  children: ReactNode;
}) {
  return (
    <div className="console-alert" data-tone={tone} role={tone === "error" ? "alert" : "status"}>
      {tone === "info" ? <Info size={16} /> : <AlertTriangle size={16} />}
      <div style={{ flex: 1, minWidth: 0 }}>{children}</div>
    </div>
  );
}

export function ConsoleEmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="console-empty-card">
      {icon}
      <h2>{title}</h2>
      <p>{description}</p>
      {action ? <div style={{ marginTop: 8 }}>{action}</div> : null}
    </div>
  );
}
