"use client";

import {
  Globe,
  KeyRound,
  Laptop,
  Loader2,
  LogOut,
  Monitor,
  MonitorSmartphone,
  Moon,
  RefreshCw,
  Save,
  ShieldCheck,
  Sun,
  Terminal,
  UserRound,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { useConsoleTheme } from "@/components/console/ConsoleThemeProvider";
import { ConfirmDialog } from "@/components/console/ui/ConsoleAlertDialog";
import { ConsoleButton } from "@/components/console/ui/ConsoleButton";
import {
  ConsoleAlert,
  ConsoleBadge,
  ConsoleEmptyState,
  type ConsoleTone,
} from "@/components/console/ui/ConsoleFeedback";
import {
  ConsoleField,
  ConsoleInput,
  ConsolePasswordField,
  ConsoleSwitch,
} from "@/components/console/ui/ConsoleFormControls";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/console/ui/ConsoleTabs";
import { consoleToast } from "@/components/console/ui/ConsoleToast";
import type { ActiveAuthSessionItem } from "@/lib/db/auth-sessions";
import type { SafeOperatorUser } from "@/lib/db/operator-users";
import { parseClientDeviceLabel } from "@/lib/format/client-device";
import { formatRoleLabel } from "@/lib/format/console-labels";
import { formatDateTime } from "@/lib/format/date-time";
import { createJsonLoader } from "@/lib/http/create-json-loader";
import { readApiError } from "@/lib/http/read-api-error";

const fetchAccountOnce = createJsonLoader<{ user: SafeOperatorUser }>("读取账号信息失败");
const fetchSessionsOnce = createJsonLoader<{ sessions: ActiveAuthSessionItem[] }>(
  "读取登录会话失败",
);

type AccountTabId = "profile" | "password" | "sessions";

function clientMeta(session: ActiveAuthSessionItem): {
  label: string;
  tone: ConsoleTone;
  icon: typeof Globe;
} {
  if (session.clientType === "cli" || session.clientId === "roll-cli") {
    return { label: "Roll CLI", tone: "accent", icon: Terminal };
  }
  if (session.clientType === "desktop" || session.clientId === "roll-desktop") {
    return { label: "Roll Desktop", tone: "info", icon: Laptop };
  }
  return { label: "Web 控制台", tone: "neutral", icon: Globe };
}

export function ConsoleAccountSettings() {
  const router = useRouter();
  const { preference, systemTheme, mounted, setPreference } = useConsoleTheme();
  const [activeTab, setActiveTab] = useState<AccountTabId>("profile");

  // Profile state
  const [user, setUser] = useState<SafeOperatorUser | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaving, setProfileSaving] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [bossUsername, setBossUsername] = useState("");

  // Password state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [revokeOthersOnPasswordChange, setRevokeOthersOnPasswordChange] = useState(true);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Sessions state
  const [sessions, setSessions] = useState<ActiveAuthSessionItem[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsRefreshing, setSessionsRefreshing] = useState(false);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ActiveAuthSessionItem | null>(null);
  const [revokeOthersOpen, setRevokeOthersOpen] = useState(false);
  const [revoking, setRevoking] = useState(false);

  const mountedRef = useRef(true);
  const sessionsReqSeq = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadAccount = useCallback(async () => {
    setProfileLoading(true);
    setProfileError(null);
    try {
      const body = await fetchAccountOnce("/api/console/account");
      if (!mountedRef.current) return;
      setUser(body.user);
      setDisplayName(body.user.displayName);
      setPhone(body.user.phone ?? "");
      setEmail(body.user.email ?? "");
      setBossUsername(body.user.bossUsername ?? "");
    } catch (loadError) {
      if (!mountedRef.current) return;
      setProfileError(loadError instanceof Error ? loadError.message : "读取账号信息失败");
    } finally {
      if (mountedRef.current) setProfileLoading(false);
    }
  }, []);

  const loadSessions = useCallback(async (isRefresh = false) => {
    const seq = ++sessionsReqSeq.current;
    if (isRefresh) setSessionsRefreshing(true);
    else setSessionsLoading(true);
    setSessionsError(null);

    try {
      const body = await fetchSessionsOnce("/api/console/sessions");
      if (!mountedRef.current || seq !== sessionsReqSeq.current) return;
      setSessions(body.sessions);
    } catch (loadError) {
      if (!mountedRef.current || seq !== sessionsReqSeq.current) return;
      setSessionsError(loadError instanceof Error ? loadError.message : "读取登录会话失败");
    } finally {
      if (mountedRef.current && seq === sessionsReqSeq.current) {
        setSessionsLoading(false);
        setSessionsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadAccount();
    void loadSessions(false);
  }, [loadAccount, loadSessions]);

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    if (profileSaving || profileLoading) return;

    const trimmedPhone = phone.trim();
    const trimmedEmail = email.trim();
    if (!trimmedPhone && !trimmedEmail) {
      setProfileError("手机号和邮箱至少需要保留一项登录方式");
      return;
    }

    setProfileError(null);
    setProfileSaving(true);
    try {
      const response = await fetch("/api/console/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: displayName.trim() || undefined,
          phone: trimmedPhone || null,
          email: trimmedEmail || null,
          bossPlatform: "zhipin",
          bossUsername: bossUsername.trim() || null,
        }),
      });
      if (!response.ok) {
        setProfileError(await readApiError(response));
        setProfileSaving(false);
        return;
      }

      const body = (await response.json()) as { user: SafeOperatorUser };
      setUser(body.user);
      setDisplayName(body.user.displayName);
      setPhone(body.user.phone ?? "");
      setEmail(body.user.email ?? "");
      setBossUsername(body.user.bossUsername ?? "");
      setProfileSaving(false);
      consoleToast.success("个人资料已更新");
      router.refresh();
    } catch {
      setProfileError("保存个人资料失败，请稍后重试");
      setProfileSaving(false);
    }
  }

  async function submitPasswordChange(event: FormEvent) {
    event.preventDefault();
    if (passwordSaving) return;

    setPasswordError(null);
    if (newPassword.length < 8) {
      setPasswordError("新密码至少需要 8 位");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("两次输入的新密码不一致");
      return;
    }

    setPasswordSaving(true);
    try {
      const response = await fetch("/api/console/account/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newPassword,
          revokeOtherSessions: revokeOthersOnPasswordChange,
        }),
      });
      if (!response.ok) {
        setPasswordError(await readApiError(response));
        setPasswordSaving(false);
        return;
      }

      const body = (await response.json()) as { revokedSessionCount: number };
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordSaving(false);
      consoleToast.success("登录密码已修改", {
        description:
          body.revokedSessionCount > 0
            ? `已退出其他 ${body.revokedSessionCount} 个活跃登录会话`
            : undefined,
      });
      if (body.revokedSessionCount > 0) {
        void loadSessions(true);
      }
    } catch {
      setPasswordError("修改密码失败，请稍后重试");
      setPasswordSaving(false);
    }
  }

  async function confirmRevokeSingleSession() {
    if (!revokeTarget || revoking) return;
    setRevoking(true);
    const wasCurrent = revokeTarget.isCurrent;

    try {
      const response = await fetch(`/api/console/sessions/${encodeURIComponent(revokeTarget.id)}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        throw new Error(await readApiError(response));
      }

      setRevokeTarget(null);
      if (wasCurrent) {
        router.replace("/login");
        router.refresh();
        return;
      }
      consoleToast.success("已踢出该设备登录会话");
      await loadSessions(true);
    } catch (revokeError) {
      consoleToast.error(revokeError instanceof Error ? revokeError.message : "吊销会话失败");
    } finally {
      setRevoking(false);
    }
  }

  async function confirmRevokeOtherSessions() {
    if (revoking) return;
    setRevoking(true);

    try {
      const response = await fetch("/api/console/sessions/revoke-others", {
        method: "POST",
      });
      if (!response.ok) {
        throw new Error(await readApiError(response));
      }

      const body = (await response.json()) as { revokedCount: number };
      setRevokeOthersOpen(false);
      consoleToast.success(`已退出其他 ${body.revokedCount} 个设备会话`);
      await loadSessions(true);
    } catch (revokeError) {
      consoleToast.error(revokeError instanceof Error ? revokeError.message : "批量吊销失败");
    } finally {
      setRevoking(false);
    }
  }

  const otherSessionCount = sessions.filter((session) => !session.isCurrent).length;
  const isProfileDirty = Boolean(
    user &&
      (displayName.trim() !== user.displayName ||
        phone.trim() !== (user.phone ?? "") ||
        email.trim() !== (user.email ?? "") ||
        bossUsername.trim() !== (user.bossUsername ?? "")),
  );
  const passwordMismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;

  return (
    <section className="console-page" aria-labelledby="console-account-title">
      <header className="console-page-header">
        <div className="console-page-header-copy">
          <h1 id="console-account-title">账号与安全</h1>
          <p>管理个人资料、控制台外观、登录密码以及 Web、终端与桌面端的活跃会话。</p>
        </div>
        <div className="console-metrics">
          <div className="console-metric-card">
            <strong>{sessions.length}</strong>
            <span>活跃会话</span>
          </div>
          <div className="console-metric-card">
            <strong>{formatRoleLabel(user?.role)}</strong>
            <span>账号角色</span>
          </div>
        </div>
      </header>

      <Tabs
        onValueChange={(next) => {
          if (next) setActiveTab(next as AccountTabId);
        }}
        value={activeTab}
      >
        <TabsList aria-label="账号设置分组" className="console-tabs-list">
          <TabsTab className="console-tabs-tab" value="profile">
            <UserRound size={15} />
            <span>个人资料</span>
          </TabsTab>
          <TabsTab className="console-tabs-tab" value="password">
            <KeyRound size={15} />
            <span>修改密码</span>
          </TabsTab>
          <TabsTab className="console-tabs-tab" value="sessions">
            <MonitorSmartphone size={15} />
            <span>已登录会话（{sessions.length}）</span>
          </TabsTab>
        </TabsList>

        <TabsPanel className="console-tabs-panel" value="profile">
          <div className="console-form-stack" style={{ gap: 18 }}>
            <div className="console-card">
              {profileLoading ? (
                <div className="console-empty-card">
                  <Loader2 className="spin" size={18} />
                  <p>正在加载个人资料...</p>
                </div>
              ) : (
                <form className="console-form-stack" onSubmit={saveProfile}>
                  <div className="console-form-grid">
                    <ConsoleField label="显示名称">
                      <ConsoleInput
                        disabled={profileSaving}
                        onValueChange={setDisplayName}
                        required
                        value={displayName}
                      />
                    </ConsoleField>
                    <ConsoleField description="推荐作为主登录方式" label="手机号（主）">
                      <ConsoleInput
                        autoComplete="tel"
                        disabled={profileSaving}
                        onValueChange={setPhone}
                        placeholder="13800000000"
                        value={phone}
                      />
                    </ConsoleField>
                    <ConsoleField description="可选，用于兼容邮箱登录" label="邮箱">
                      <ConsoleInput
                        autoComplete="email"
                        disabled={profileSaving}
                        onValueChange={setEmail}
                        placeholder="name@company.com"
                        type="email"
                        value={email}
                      />
                    </ConsoleField>
                    <ConsoleField description="运营场景个人资料标识，可选" label="Boss 用户名">
                      <ConsoleInput
                        disabled={profileSaving}
                        onValueChange={setBossUsername}
                        placeholder="未绑定可留空"
                        value={bossUsername}
                      />
                    </ConsoleField>
                  </div>

                  {profileError ? <ConsoleAlert tone="error">{profileError}</ConsoleAlert> : null}

                  <div className="console-row-actions">
                    <ConsoleButton
                      disabled={profileSaving || !isProfileDirty}
                      type="submit"
                      variant="primary"
                    >
                      {profileSaving ? <Loader2 className="spin" size={15} /> : <Save size={15} />}
                      保存资料
                    </ConsoleButton>
                    {!isProfileDirty && !profileSaving ? (
                      <span style={{ fontSize: 12, color: "var(--fg-dim)" }}>当前资料已是最新</span>
                    ) : null}
                  </div>
                </form>
              )}
            </div>

            <div className="console-card console-theme-card">
              <div className="console-theme-card-head">
                <h2>控制台外观</h2>
                <p>选择管理控制台的浅色或深色主题；官网首页保持原有风格不受影响。</p>
              </div>
              <fieldset aria-label="控制台外观模式" className="console-theme-options">
                <button
                  aria-pressed={preference === "system"}
                  className="console-theme-option"
                  onClick={() => setPreference("system")}
                  type="button"
                >
                  <span className="console-theme-option-top">
                    <Monitor size={15} />
                    <span>跟随系统</span>
                  </span>
                  <small>
                    {mounted
                      ? `当前系统为${systemTheme === "dark" ? "深色" : "浅色"}外观`
                      : "自动匹配操作系统外观"}
                  </small>
                </button>
                <button
                  aria-pressed={preference === "light"}
                  className="console-theme-option"
                  onClick={() => setPreference("light")}
                  type="button"
                >
                  <span className="console-theme-option-top">
                    <Sun size={15} />
                    <span>浅色模式</span>
                  </span>
                  <small>明亮清爽，适合日间高频办公与表格阅读</small>
                </button>
                <button
                  aria-pressed={preference === "dark"}
                  className="console-theme-option"
                  onClick={() => setPreference("dark")}
                  type="button"
                >
                  <span className="console-theme-option-top">
                    <Moon size={15} />
                    <span>深色模式</span>
                  </span>
                  <small>低眩光沉静视觉，适合弱光环境专注操作</small>
                </button>
              </fieldset>
            </div>
          </div>
        </TabsPanel>

        <TabsPanel className="console-tabs-panel" value="password">
          <div className="console-card" style={{ maxWidth: 560 }}>
            <form className="console-form-stack" onSubmit={submitPasswordChange}>
              <ConsoleField label="当前密码">
                <ConsolePasswordField
                  autoComplete="current-password"
                  disabled={passwordSaving}
                  onValueChange={setCurrentPassword}
                  placeholder="请输入当前登录密码"
                  required
                  value={currentPassword}
                />
              </ConsoleField>
              <ConsoleField description="至少 8 位字符，建议包含字母与数字" label="新密码">
                <ConsolePasswordField
                  autoComplete="new-password"
                  disabled={passwordSaving}
                  minLength={8}
                  onValueChange={setNewPassword}
                  placeholder="输入新密码（至少 8 位）"
                  required
                  value={newPassword}
                />
              </ConsoleField>
              <ConsoleField
                error={passwordMismatch ? "两次输入的新密码不一致" : undefined}
                label="确认新密码"
              >
                <ConsolePasswordField
                  autoComplete="new-password"
                  disabled={passwordSaving}
                  minLength={8}
                  onValueChange={setConfirmPassword}
                  placeholder="再次输入新密码"
                  required
                  value={confirmPassword}
                />
              </ConsoleField>

              <ConsoleSwitch
                checked={revokeOthersOnPasswordChange}
                disabled={passwordSaving}
                label="修改密码后同时退出其他所有设备（Web / CLI / Desktop）"
                onCheckedChange={setRevokeOthersOnPasswordChange}
              />

              {passwordError ? <ConsoleAlert tone="error">{passwordError}</ConsoleAlert> : null}

              <div>
                <ConsoleButton disabled={passwordSaving} type="submit" variant="primary">
                  {passwordSaving ? (
                    <Loader2 className="spin" size={15} />
                  ) : (
                    <ShieldCheck size={15} />
                  )}
                  确认修改密码
                </ConsoleButton>
              </div>
            </form>
          </div>
        </TabsPanel>

        <TabsPanel className="console-tabs-panel" value="sessions">
          <div className="console-form-stack">
            <div className="console-toolbar">
              <p style={{ margin: 0, fontSize: 13, color: "var(--fg-muted)" }}>
                踢出某个 CLI 或 Desktop 会话后，其刷新令牌族将立即作废，无法继续自动续期或换票。
              </p>
              <div className="console-row-actions">
                <ConsoleButton
                  disabled={sessionsRefreshing || sessionsLoading}
                  onClick={() => void loadSessions(true)}
                  size="sm"
                  variant="secondary"
                >
                  <RefreshCw className={sessionsRefreshing ? "spin" : undefined} size={14} />
                  刷新
                </ConsoleButton>
                <ConsoleButton
                  disabled={otherSessionCount === 0 || revoking}
                  onClick={() => setRevokeOthersOpen(true)}
                  size="sm"
                  variant="danger"
                >
                  <LogOut size={14} />
                  退出其他全部设备（{otherSessionCount}）
                </ConsoleButton>
              </div>
            </div>

            {sessionsError ? <ConsoleAlert tone="error">{sessionsError}</ConsoleAlert> : null}

            {sessionsLoading ? (
              <div className="console-empty-card">
                <Loader2 className="spin" size={18} />
                <p>正在读取活跃登录会话...</p>
              </div>
            ) : sessions.length === 0 ? (
              <ConsoleEmptyState
                description="未查询到活跃会话记录。"
                icon={<MonitorSmartphone size={22} />}
                title="暂无活跃会话"
              />
            ) : (
              <div className="console-table-wrap">
                <table className="console-table">
                  <thead>
                    <tr>
                      <th>客户端与设备</th>
                      <th>类型</th>
                      <th>最近活跃</th>
                      <th>登录时间</th>
                      <th>有效期至</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.map((session) => {
                      const meta = clientMeta(session);
                      const Icon = meta.icon;
                      const parsedDevice = parseClientDeviceLabel(
                        session.deviceName,
                        session.clientType,
                        session.clientId,
                      );

                      return (
                        <tr key={session.id}>
                          <td>
                            <div className="console-cell-stack">
                              <strong title={parsedDevice.rawDetail ?? undefined}>
                                {parsedDevice.label}
                                {session.isCurrent ? (
                                  <span style={{ marginLeft: 8 }}>
                                    <ConsoleBadge tone="success">当前会话</ConsoleBadge>
                                  </span>
                                ) : null}
                              </strong>
                              <small>{session.clientId}</small>
                            </div>
                          </td>
                          <td className="console-nowrap">
                            <ConsoleBadge tone={meta.tone}>
                              <Icon size={12} />
                              {meta.label}
                            </ConsoleBadge>
                          </td>
                          <td className="console-nowrap">{formatDateTime(session.lastUsedAt)}</td>
                          <td className="console-nowrap">{formatDateTime(session.createdAt)}</td>
                          <td className="console-nowrap">{formatDateTime(session.expiresAt)}</td>
                          <td className="console-nowrap">
                            <ConsoleButton
                              disabled={revoking}
                              onClick={() => setRevokeTarget(session)}
                              size="sm"
                              variant={session.isCurrent ? "ghost" : "danger"}
                            >
                              <LogOut size={14} />
                              {session.isCurrent ? "退出当前" : "踢下线"}
                            </ConsoleButton>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </TabsPanel>
      </Tabs>

      <ConfirmDialog
        confirmLabel={revokeTarget?.isCurrent ? "确认退出" : "确认踢下线"}
        description={
          revokeTarget
            ? revokeTarget.isCurrent
              ? "退出当前 Web 会话后将返回登录页，需要重新登录。"
              : `将立即吊销「${revokeTarget.deviceName || revokeTarget.clientId}」的登录凭证及其刷新令牌链。`
            : undefined
        }
        onConfirm={confirmRevokeSingleSession}
        onOpenChange={(open) => {
          if (!open && !revoking) setRevokeTarget(null);
        }}
        open={revokeTarget !== null}
        pending={revoking}
        title={revokeTarget?.isCurrent ? "退出当前会话" : "踢出设备会话"}
        tone="danger"
      />

      <ConfirmDialog
        confirmLabel="全部退出"
        description={`将立即吊销除当前浏览器外其余 ${otherSessionCount} 个活跃登录会话（包含 Web、Roll CLI 与 Roll Desktop）。`}
        onConfirm={confirmRevokeOtherSessions}
        onOpenChange={(open) => {
          if (!open && !revoking) setRevokeOthersOpen(false);
        }}
        open={revokeOthersOpen}
        pending={revoking}
        title="退出其他全部设备"
        tone="danger"
      />
    </section>
  );
}
