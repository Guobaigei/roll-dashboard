import assert from "node:assert/strict";
import test from "node:test";

import {
  appendOnboardedUserToken,
  hasUserCompletedOnboarding,
  parseOnboardedUserTokens,
  resolveDefaultWorkspace,
  userOnboardingToken,
} from "../lib/console/onboarding.ts";
import {
  computeQuickTogglePreference,
  parseConsoleThemePreference,
  resolveConsoleTheme,
} from "../lib/console/theme.ts";
import { parseClientDeviceLabel } from "../lib/format/client-device.ts";
import {
  formatBrandSyncIssue,
  formatRoleBadge,
  formatRoleLabel,
  formatScopeLabel,
  formatTenantStatus,
} from "../lib/format/console-labels.ts";

test("parseClientDeviceLabel turns browser UA into readable browser and OS label while preserving custom names", () => {
  const chromeMac = parseClientDeviceLabel(
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.7977.167 Safari/537.36",
    "web",
    "roll-web",
  );
  assert.equal(chromeMac.label, "Chrome · macOS");
  assert.ok(chromeMac.rawDetail?.startsWith("Mozilla/5.0"));

  const edgeWin = parseClientDeviceLabel(
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0",
    "web",
    "roll-web",
  );
  assert.equal(edgeWin.label, "Edge · Windows");

  const customCli = parseClientDeviceLabel("小王的 MacBook CLI", "cli", "roll-cli");
  assert.equal(customCli.label, "小王的 MacBook CLI");
  assert.equal(customCli.rawDetail, null);

  const emptyDesktop = parseClientDeviceLabel(null, "desktop", "roll-desktop");
  assert.equal(emptyDesktop.label, "Roll 桌面端");
});

test("console labels format roles, tenant statuses, and scopes into clear Chinese", () => {
  assert.equal(formatRoleLabel("admin"), "管理员");
  assert.equal(formatRoleLabel("operator"), "运营");
  assert.equal(formatRoleLabel("user"), "成员");
  assert.equal(formatRoleBadge("admin").tone, "accent");

  assert.deepEqual(formatTenantStatus("active", true), { label: "运行中", tone: "success" });
  assert.deepEqual(formatTenantStatus("active", false), { label: "初始化中", tone: "warning" });
  assert.deepEqual(formatTenantStatus("disabled"), { label: "已停用", tone: "neutral" });

  assert.equal(formatScopeLabel("tenant-config:write"), "修改租户配置");
  assert.equal(formatScopeLabel("reply-policy:read"), "读取回复策略");
  assert.equal(formatScopeLabel("unknown:scope"), "unknown:scope");
});

test("brand sync reports the tenant outcome and keeps Duliday errors visible", () => {
  const errorMessage = "Duliday job list page 1 failed (HTTP 200, code 30007): 帐号异常";
  assert.equal(
    formatBrandSyncIssue({ status: "failed", errorMessage, error: "legacy" }),
    errorMessage,
  );
  assert.equal(formatBrandSyncIssue({ status: "failed", error: "legacy" }), "legacy");
  assert.equal(
    formatBrandSyncIssue({ status: "skipped", reason: "sync_disabled" }),
    "sync_disabled",
  );
  assert.equal(formatBrandSyncIssue({ status: "failed" }), "未返回具体原因");
  assert.equal(formatBrandSyncIssue({ status: "success" }), null);
});

test("resolveDefaultWorkspace routes admin without tenants to admin users and tracks onboarding tokens per user", () => {
  assert.deepEqual(resolveDefaultWorkspace("user", 0), {
    href: "/console/devices",
    label: "我的设备",
  });
  assert.deepEqual(resolveDefaultWorkspace("operator", 2), {
    href: "/console/tenants",
    label: "我的租户",
  });
  assert.deepEqual(resolveDefaultWorkspace("admin", 0), {
    href: "/console/admin/users",
    label: "用户管理",
  });
  assert.deepEqual(resolveDefaultWorkspace("admin", 1), {
    href: "/console/tenants",
    label: "我的租户",
  });

  const userA = "11111111-aaaa-4bbb-8ccc-222222222222";
  const userB = "33333333-dddd-4eee-8fff-444444444444";
  assert.equal(hasUserCompletedOnboarding(undefined, userA), false);

  const afterA = appendOnboardedUserToken("", userA);
  assert.equal(hasUserCompletedOnboarding(afterA, userA), true);
  assert.equal(hasUserCompletedOnboarding(afterA, userB), false);

  const afterB = appendOnboardedUserToken(afterA, userB);
  assert.equal(hasUserCompletedOnboarding(afterB, userA), true);
  assert.equal(hasUserCompletedOnboarding(afterB, userB), true);
  assert.deepEqual(parseOnboardedUserTokens(afterB), [
    userOnboardingToken(userB),
    userOnboardingToken(userA),
  ]);
});

test("console theme helpers parse safely, resolve system preference, and revert to system on opposite quick toggle", () => {
  assert.equal(parseConsoleThemePreference(undefined), "system");
  assert.equal(parseConsoleThemePreference("invalid"), "system");
  assert.equal(parseConsoleThemePreference("light"), "light");
  assert.equal(parseConsoleThemePreference("dark"), "dark");

  assert.equal(resolveConsoleTheme("system", "light"), "light");
  assert.equal(resolveConsoleTheme("system", "dark"), "dark");
  assert.equal(resolveConsoleTheme("light", "dark"), "light");
  assert.equal(resolveConsoleTheme("dark", "light"), "dark");

  // Starting on light OS + system preference: toggling pins "dark"; toggling again returns to "system"
  assert.equal(computeQuickTogglePreference("system", "light"), "dark");
  assert.equal(computeQuickTogglePreference("dark", "light"), "system");

  // Starting on dark OS + system preference: toggling pins "light"; toggling again returns to "system"
  assert.equal(computeQuickTogglePreference("system", "dark"), "light");
  assert.equal(computeQuickTogglePreference("light", "dark"), "system");

  // If user explicitly pinned "dark" on a dark OS, toggling moves to "light"
  assert.equal(computeQuickTogglePreference("dark", "dark"), "light");
});
