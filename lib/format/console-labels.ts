import type { ReplyAuthorityAuthScope } from "@/lib/auth/reply-authority-exchange";
import type { BrandSyncTenantResult } from "@/lib/reply-authority/types";

export type ConsoleLabelTone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

export const REPLY_AUTHORITY_SCOPE_LABELS: Record<ReplyAuthorityAuthScope, string> = {
  "tenant-config:read": "读取租户配置",
  "tenant-config:write": "修改租户配置",
  "brand-config:read": "读取品牌数据",
  "brand-sync:read": "查看同步历史",
  "brand-sync:write": "触发品牌同步",
  "reply-policy:read": "读取回复策略",
  "reply-policy:write": "修改回复策略",
  "reply-policy:validate": "校验策略补丁",
  "reply-policy:preview": "预览回复效果",
  "reply-policy:judge": "评测回复策略",
  "reply-feedback:write": "上报回复反馈",
};

export function formatRoleLabel(role: string | null | undefined): string {
  if (role === "admin") return "管理员";
  if (role === "operator") return "运营";
  if (role === "user") return "成员";
  return "—";
}

export function formatRoleBadge(role: string | null | undefined): {
  label: string;
  tone: ConsoleLabelTone;
} {
  if (role === "admin") return { label: "管理员", tone: "accent" };
  if (role === "operator") return { label: "运营", tone: "info" };
  return { label: "成员", tone: "neutral" };
}

export function formatTenantStatus(
  status: string | null | undefined,
  ready?: boolean,
): { label: string; tone: ConsoleLabelTone } {
  const normalized = (status ?? "").trim().toLowerCase();
  if (normalized === "active" || normalized === "ready") {
    return {
      label: ready === false ? "初始化中" : "运行中",
      tone: ready === false ? "warning" : "success",
    };
  }
  if (normalized === "inactive" || normalized === "disabled" || normalized === "archived") {
    return { label: "已停用", tone: "neutral" };
  }
  if (normalized === "pending" || normalized === "initializing") {
    return { label: "初始化中", tone: "warning" };
  }
  if (normalized === "error" || normalized === "failed") {
    return { label: "异常", tone: "danger" };
  }
  return { label: status?.trim() || "未知", tone: ready ? "success" : "warning" };
}

export function formatBrandSyncIssue(result: BrandSyncTenantResult): string | null {
  if (result.status === "success") return null;
  return (
    result.errorMessage || result.error || result.reason || result.errorType || "未返回具体原因"
  );
}

export function formatScopeLabel(scope: string): string {
  return REPLY_AUTHORITY_SCOPE_LABELS[scope as ReplyAuthorityAuthScope] ?? scope;
}
