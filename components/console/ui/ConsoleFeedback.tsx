import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import type { ReactNode } from "react";

export type ConsoleTone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

export function ConsoleBadge({
  tone = "neutral",
  title,
  children,
}: {
  tone?: ConsoleTone;
  title?: string;
  children: ReactNode;
}) {
  return (
    <span className="console-badge" data-tone={tone} title={title}>
      {children}
    </span>
  );
}

export function ConsoleAlert({
  tone = "info",
  children,
}: {
  tone?: "info" | "success" | "warning" | "error";
  children: ReactNode;
}) {
  return (
    <div className="console-alert" data-tone={tone} role={tone === "error" ? "alert" : "status"}>
      {tone === "info" ? (
        <Info size={16} />
      ) : tone === "success" ? (
        <CheckCircle2 size={16} />
      ) : (
        <AlertTriangle size={16} />
      )}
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
