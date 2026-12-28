"use client";

import {
  ArrowUpRight,
  Check,
  Copy,
  Eye,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCog,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { ConfirmDialog } from "@/components/console/ui/ConsoleAlertDialog";
import { ConsoleButton } from "@/components/console/ui/ConsoleButton";
import { ConsoleDialog } from "@/components/console/ui/ConsoleDialog";
import { ConsoleDrawer } from "@/components/console/ui/ConsoleDrawer";
import {
  ConsoleAlert,
  ConsoleBadge,
  ConsoleEmptyState,
  type ConsoleTone,
} from "@/components/console/ui/ConsoleFeedback";
import {
  ConsoleField,
  ConsoleInput,
  ConsoleSeparator,
} from "@/components/console/ui/ConsoleFormControls";
import { ConsolePagination } from "@/components/console/ui/ConsolePagination";
import { ConsoleSelect } from "@/components/console/ui/ConsoleSelect";
import { consoleToast } from "@/components/console/ui/ConsoleToast";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import type { RollUserRole, RollUserStatus } from "@/lib/auth/identifier";
import type {
  AdminPasswordSetupLinkResult,
  AdminUserDetail,
  AdminUserSummary,
} from "@/lib/console/admin-types";
import type { AdminUsersPageResult, AdminUsersPageSummary } from "@/lib/db/admin-users";
import { formatScopeLabel } from "@/lib/format/console-labels";
import { formatDateTime } from "@/lib/format/date-time";
import { createJsonLoader } from "@/lib/http/create-json-loader";
import { DEFAULT_PAGE_SIZE, type PaginationMeta } from "@/lib/http/pagination";
import { readApiError } from "@/lib/http/read-api-error";

const fetchAdminUsersPageOnce = createJsonLoader<AdminUsersPageResult>("加载用户列表失败");
const fetchAdminUserDetailOnce = createJsonLoader<AdminUserDetail>("读取用户详情失败");

function buildAdminUsersUrl(params: {
  q: string;
  role: string;
  status: string;
  page: number;
  pageSize: number;
}) {
  const search = new URLSearchParams();
  search.set("page", String(params.page));
  search.set("pageSize", String(params.pageSize));
  if (params.q.trim()) search.set("q", params.q.trim());
  if (params.role !== "all") search.set("role", params.role);
  if (params.status !== "all") search.set("status", params.status);
  return `/api/admin/users?${search.toString()}`;
}

const ROLE_FILTER_OPTIONS = [
  { value: "all", label: "全部角色" },
  { value: "admin", label: "管理员" },
  { value: "operator", label: "运营" },
  { value: "user", label: "成员" },
] as const;

const STATUS_FILTER_OPTIONS = [
  { value: "all", label: "全部状态" },
  { value: "active", label: "活跃" },
  { value: "pending_setup", label: "待设密激活" },
  { value: "disabled", label: "已禁用" },
] as const;

const EDIT_ROLE_OPTIONS = [
  { value: "user", label: "成员" },
  { value: "operator", label: "运营" },
  { value: "admin", label: "管理员" },
] as const;

const EDIT_STATUS_OPTIONS = [
  { value: "active", label: "活跃" },
  { value: "disabled", label: "已禁用" },
] as const;

function roleBadge(role: RollUserRole): { label: string; tone: ConsoleTone } {
  if (role === "admin") return { label: "管理员", tone: "accent" };
  if (role === "operator") return { label: "运营", tone: "info" };
  return { label: "成员", tone: "neutral" };
}

function deviceStatusBadge(status: string): { label: string; tone: ConsoleTone } {
  if (status === "paired") return { label: "已配对", tone: "success" };
  if (status === "pending") return { label: "待兑换", tone: "warning" };
  if (status === "revoked") return { label: "已解除", tone: "danger" };
  if (status === "expired") return { label: "已过期", tone: "neutral" };
  return { label: status, tone: "neutral" };
}

function userPrimaryContact(user: AdminUserSummary) {
  return user.phone ?? user.email ?? user.id.slice(0, 8);
}

export function AdminUsersManager({
  currentAdminId,
  initialStatusFilter = "all",
}: {
  currentAdminId: string;
  initialStatusFilter?: string;
}) {
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    total: 0,
    totalPages: 1,
  });
  const [summary, setSummary] = useState<AdminUsersPageSummary>({
    totalUsers: 0,
    activeUsers: 0,
    pendingSetupUsers: 0,
    activeAdmins: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const debouncedQuery = useDebouncedValue(query, 250, () => setPage(1));

  const [detailUserId, setDetailUserId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [editTarget, setEditTarget] = useState<AdminUserSummary | null>(null);
  const [editRole, setEditRole] = useState<RollUserRole>("user");
  const [editStatus, setEditStatus] = useState<RollUserStatus>("active");
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [setupConfirmUser, setSetupConfirmUser] = useState<AdminUserSummary | null>(null);
  const [setupGenerating, setSetupGenerating] = useState(false);
  const [setupResult, setSetupResult] = useState<AdminPasswordSetupLinkResult | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const mountedRef = useRef(true);
  const reqSeqRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadUsers = useCallback(
    async (
      params: { q: string; role: string; status: string; page: number; pageSize: number },
      isRefresh = false,
    ) => {
      const seq = ++reqSeqRef.current;
      if (isRefresh || hasLoadedOnceRef.current) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const body = await fetchAdminUsersPageOnce(buildAdminUsersUrl(params));
        if (!mountedRef.current || seq !== reqSeqRef.current) return;
        hasLoadedOnceRef.current = true;
        setUsers(body.users);
        setPagination(body.pagination);
        setSummary(body.summary);
        if (body.pagination.page !== params.page) {
          setPage(body.pagination.page);
        }
      } catch (loadError) {
        if (!mountedRef.current || seq !== reqSeqRef.current) return;
        setError(loadError instanceof Error ? loadError.message : "加载用户列表失败");
      } finally {
        if (mountedRef.current && seq === reqSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    void loadUsers(
      {
        q: debouncedQuery,
        role: roleFilter,
        status: statusFilter,
        page,
        pageSize,
      },
      false,
    );
  }, [debouncedQuery, roleFilter, statusFilter, page, pageSize, loadUsers]);

  useEffect(() => {
    if (!detailUserId) {
      setDetail(null);
      setDetailError(null);
      setDetailLoading(false);
      return;
    }

    let cancelled = false;
    setDetailLoading(true);
    setDetailError(null);

    fetchAdminUserDetailOnce(`/api/admin/users/${encodeURIComponent(detailUserId)}`)
      .then((body) => {
        if (!cancelled) setDetail(body);
      })
      .catch((loadError) => {
        if (!cancelled) {
          setDetailError(loadError instanceof Error ? loadError.message : "读取用户详情失败");
        }
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [detailUserId]);

  const hasActiveFilters =
    query.trim().length > 0 || roleFilter !== "all" || statusFilter !== "all";

  function handleQueryChange(next: string) {
    setQuery(next);
  }

  function handleRoleFilterChange(next: string) {
    setRoleFilter(next);
    setPage(1);
  }

  function handleStatusFilterChange(next: string) {
    setStatusFilter(next);
    setPage(1);
  }

  function resetFilters() {
    setQuery("");
    setRoleFilter("all");
    setStatusFilter("all");
    setPage(1);
  }

  function openEditDialog(user: AdminUserSummary) {
    setEditTarget(user);
    setEditRole(user.role);
    setEditStatus(user.status);
    setEditError(null);
  }

  async function saveUserChanges() {
    if (!editTarget || editSaving) return;
    setEditSaving(true);
    setEditError(null);

    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(editTarget.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: editRole, status: editStatus }),
      });

      if (!response.ok) {
        setEditError(await readApiError(response));
        setEditSaving(false);
        return;
      }

      const body = (await response.json()) as {
        user: AdminUserSummary;
        revokedSessionCount: number;
      };
      setUsers((current) => current.map((item) => (item.id === body.user.id ? body.user : item)));
      setEditTarget(null);
      setEditSaving(false);
      consoleToast.success("账号设置已更新", {
        description:
          body.revokedSessionCount > 0
            ? `已同步吊销 ${body.revokedSessionCount} 个活跃登录会话`
            : undefined,
      });
      void loadUsers(
        { q: debouncedQuery, role: roleFilter, status: statusFilter, page, pageSize },
        true,
      );
    } catch {
      setEditError("保存失败，请稍后重试");
      setEditSaving(false);
    }
  }

  async function confirmGenerateSetupLink() {
    if (!setupConfirmUser || setupGenerating) return;
    setSetupGenerating(true);

    try {
      const response = await fetch(
        `/api/admin/users/${encodeURIComponent(setupConfirmUser.id)}/password-setup-link`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expiresInDays: 7 }),
        },
      );

      if (!response.ok) {
        throw new Error(await readApiError(response));
      }

      const result = (await response.json()) as AdminPasswordSetupLinkResult;
      setSetupConfirmUser(null);
      setSetupResult(result);
      setCopiedUrl(false);
      setUsers((current) =>
        current.map((item) =>
          item.id === result.userId ? { ...item, hasPendingSetupLink: true } : item,
        ),
      );
      consoleToast.success("已生成一次性设密链接");
    } catch (generateError) {
      consoleToast.error(
        generateError instanceof Error ? generateError.message : "生成设密链接失败",
      );
    } finally {
      setSetupGenerating(false);
    }
  }

  async function copySetupUrl() {
    if (!setupResult) return;
    try {
      await navigator.clipboard.writeText(setupResult.setupUrl);
      setCopiedUrl(true);
      consoleToast.success("已复制设密链接");
    } catch {
      consoleToast.error("复制失败，请手动选中复制");
    }
  }

  return (
    <section className="console-page" aria-labelledby="admin-users-title">
      <header className="console-page-header">
        <div className="console-page-header-copy">
          <h1 id="admin-users-title">用户管理</h1>
          <p>管理 Roll 统一账号的角色、启停状态，支持一键签发迁移激活或重置密码链接。</p>
        </div>
        <div className="console-metrics">
          <div className="console-metric-card">
            <strong>{summary.totalUsers}</strong>
            <span>总用户</span>
          </div>
          <div className="console-metric-card">
            <strong>{summary.activeUsers}</strong>
            <span>活跃</span>
          </div>
          <button
            className="console-metric-card console-metric-card-btn"
            data-active={statusFilter === "pending_setup" ? "true" : "false"}
            onClick={() =>
              handleStatusFilterChange(statusFilter === "pending_setup" ? "all" : "pending_setup")
            }
            title="点击筛选待设密激活账号"
            type="button"
          >
            <strong>{summary.pendingSetupUsers}</strong>
            <span>待设密</span>
          </button>
          <div className="console-metric-card">
            <strong>{summary.activeAdmins}</strong>
            <span>管理员</span>
          </div>
        </div>
      </header>

      <div className="console-toolbar">
        <div className="console-toolbar-filters">
          <div className="console-search-box">
            <Search className="console-search-icon" size={15} />
            <ConsoleInput
              aria-label="搜索用户"
              onValueChange={handleQueryChange}
              placeholder="按姓名、手机号、邮箱、Boss 用户名搜索..."
              value={query}
            />
          </div>
          <div className="console-filter-select">
            <ConsoleSelect
              ariaLabel="按角色筛选"
              onValueChange={handleRoleFilterChange}
              options={ROLE_FILTER_OPTIONS}
              value={roleFilter}
            />
          </div>
          <div className="console-filter-select">
            <ConsoleSelect
              ariaLabel="按状态筛选"
              onValueChange={handleStatusFilterChange}
              options={STATUS_FILTER_OPTIONS}
              value={statusFilter}
            />
          </div>
        </div>

        <ConsoleButton
          disabled={refreshing || loading}
          onClick={() =>
            void loadUsers(
              { q: debouncedQuery, role: roleFilter, status: statusFilter, page, pageSize },
              true,
            )
          }
          size="sm"
          variant="ghost"
        >
          <RefreshCw className={refreshing ? "spin" : undefined} size={14} />
          刷新
        </ConsoleButton>
      </div>

      {error ? <ConsoleAlert tone="error">{error}</ConsoleAlert> : null}

      {loading ? (
        <div className="console-empty-card">
          <Loader2 className="spin" size={20} />
          <p>正在加载用户列表...</p>
        </div>
      ) : users.length === 0 ? (
        <ConsoleEmptyState
          action={
            hasActiveFilters ? (
              <ConsoleButton onClick={resetFilters} size="sm" variant="secondary">
                重置筛选
              </ConsoleButton>
            ) : undefined
          }
          description="没有匹配当前筛选条件的账号，可一键重置条件查看全部用户。"
          icon={<Users size={22} />}
          title="未找到匹配用户"
        />
      ) : (
        <>
          <div className="console-table-wrap">
            <table className="console-table">
              <thead>
                <tr>
                  <th>用户与身份</th>
                  <th>角色</th>
                  <th>状态</th>
                  <th>租户 / 会话 / 设备</th>
                  <th>创建时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => {
                  const role = roleBadge(user.role);
                  const isSelf = user.id === currentAdminId;

                  return (
                    <tr key={user.id}>
                      <td>
                        <div className="console-cell-stack">
                          <strong>
                            {user.displayName}
                            {isSelf ? (
                              <span style={{ marginLeft: 6 }}>
                                <ConsoleBadge tone="accent">当前账号</ConsoleBadge>
                              </span>
                            ) : null}
                          </strong>
                          <small>{userPrimaryContact(user)}</small>
                          {user.phone && user.email ? <small>{user.email}</small> : null}
                        </div>
                      </td>
                      <td>
                        <ConsoleBadge tone={role.tone}>{role.label}</ConsoleBadge>
                      </td>
                      <td>
                        <div className="console-scope-chips">
                          <ConsoleBadge tone={user.status === "active" ? "success" : "danger"}>
                            {user.status === "active" ? "活跃" : "已禁用"}
                          </ConsoleBadge>
                          {!user.hasPassword ? (
                            <ConsoleBadge tone="warning">待设密激活</ConsoleBadge>
                          ) : null}
                        </div>
                      </td>
                      <td>
                        <div className="console-scope-chips">
                          <ConsoleBadge tone={user.effectiveTenantCount > 0 ? "info" : "neutral"}>
                            {user.effectiveTenantCount} 租户
                          </ConsoleBadge>
                          <ConsoleBadge tone="neutral">{user.activeSessionCount} 会话</ConsoleBadge>
                          <ConsoleBadge tone="neutral">{user.activeDeviceCount} 设备</ConsoleBadge>
                        </div>
                      </td>
                      <td className="console-nowrap">{formatDateTime(user.createdAt)}</td>
                      <td className="console-nowrap">
                        <div className="console-row-actions">
                          <ConsoleButton
                            onClick={() => setDetailUserId(user.id)}
                            size="sm"
                            variant="ghost"
                          >
                            <Eye size={14} />
                            详情
                          </ConsoleButton>
                          <ConsoleButton
                            disabled={user.status !== "active"}
                            onClick={() => setSetupConfirmUser(user)}
                            size="sm"
                            title={
                              user.status !== "active"
                                ? "已禁用账号不能生成设密链接"
                                : user.hasPassword
                                  ? "签发一次性重置密码链接"
                                  : "签发一次性迁移设密激活链接"
                            }
                            variant="ghost"
                          >
                            <Link2 size={14} />
                            {user.hasPassword ? "重置链接" : "设密链接"}
                          </ConsoleButton>
                          <ConsoleButton
                            disabled={isSelf}
                            onClick={() => openEditDialog(user)}
                            size="sm"
                            title={
                              isSelf ? "不能修改当前登录管理员自身的角色或状态" : "编辑角色与状态"
                            }
                            variant="ghost"
                          >
                            <UserCog size={14} />
                            管理
                          </ConsoleButton>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ConsolePagination
            disabled={refreshing}
            onPageChange={setPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            }}
            pagination={pagination}
          />
        </>
      )}

      {/* User Detail Drawer */}
      <ConsoleDrawer
        description={detail ? `${userPrimaryContact(detail.user)} · ${detail.user.id}` : undefined}
        headerExtra={<p className="console-page-eyebrow">账号详情</p>}
        onOpenChange={(open) => {
          if (!open) setDetailUserId(null);
        }}
        open={detailUserId !== null}
        side="right"
        title={detail ? detail.user.displayName : "用户详情"}
      >
        {detailLoading ? (
          <div className="console-empty-card">
            <Loader2 className="spin" size={18} />
            <p>正在加载用户详情...</p>
          </div>
        ) : detailError ? (
          <ConsoleAlert tone="error">{detailError}</ConsoleAlert>
        ) : detail ? (
          <div className="console-form-stack">
            <section className="console-detail-section">
              <h3>身份与绑定</h3>
              <dl className="console-kv-list">
                <div>
                  <dt>角色</dt>
                  <dd>{roleBadge(detail.user.role).label}</dd>
                </div>
                <div>
                  <dt>账号状态</dt>
                  <dd>
                    {detail.user.status === "active" ? "活跃" : "已禁用"} ·{" "}
                    {detail.user.hasPassword ? "已设密码" : "尚未设密"}
                  </dd>
                </div>
                <div>
                  <dt>手机号</dt>
                  <dd>{detail.user.phone ?? "未绑定"}</dd>
                </div>
                <div>
                  <dt>邮箱</dt>
                  <dd>{detail.user.email ?? "未绑定"}</dd>
                </div>
                <div>
                  <dt>Boss 用户名</dt>
                  <dd>{detail.user.bossUsername ?? "未绑定"}</dd>
                </div>
                <div>
                  <dt>创建时间</dt>
                  <dd>{formatDateTime(detail.user.createdAt)}</dd>
                </div>
              </dl>
            </section>

            <section className="console-detail-section">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <h3>合并生效的 Reply Authority 权限</h3>
                <Link
                  className="console-btn"
                  data-size="sm"
                  data-variant="secondary"
                  href={`/console/admin/grants?userId=${encodeURIComponent(detail.user.id)}`}
                >
                  <ShieldCheck size={14} />
                  管理授权
                  <ArrowUpRight size={13} />
                </Link>
              </div>
              {detail.effectiveGrant.tenantIds.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: "var(--fg-muted)" }}>
                  该用户当前没有任何生效租户授权。
                </p>
              ) : (
                <>
                  <div className="console-scope-chips">
                    {detail.effectiveGrant.tenantIds.map((tenantId) => (
                      <span className="console-code-chip" key={tenantId}>
                        {tenantId}
                      </span>
                    ))}
                  </div>
                  <ConsoleSeparator />
                  <div className="console-scope-chips">
                    {detail.effectiveGrant.scopes.map((scope) => (
                      <ConsoleBadge key={scope} title={scope} tone="info">
                        {formatScopeLabel(scope)}
                      </ConsoleBadge>
                    ))}
                  </div>
                </>
              )}
            </section>

            <section className="console-detail-section">
              <h3>活跃客户端会话（{detail.activeSessions.length}）</h3>
              {detail.activeSessions.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: "var(--fg-muted)" }}>暂无活跃会话</p>
              ) : (
                <div className="console-form-stack" style={{ gap: 8 }}>
                  {detail.activeSessions.map((session) => (
                    <div
                      key={session.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 8,
                        fontSize: 12,
                      }}
                    >
                      <span>
                        <strong>{session.clientId}</strong>{" "}
                        <span style={{ color: "var(--fg-muted)" }}>
                          {session.deviceName || session.clientType}
                        </span>
                      </span>
                      <span style={{ color: "var(--fg-muted)" }}>
                        {formatDateTime(session.lastUsedAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="console-detail-section">
              <h3>已绑定 Companion 设备（{detail.devices.length}）</h3>
              {detail.devices.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: "var(--fg-muted)" }}>暂无绑定设备</p>
              ) : (
                <div className="console-form-stack" style={{ gap: 8 }}>
                  {detail.devices.map((device) => {
                    const badge = deviceStatusBadge(device.status);
                    return (
                      <div
                        key={device.id}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          gap: 8,
                          fontSize: 12,
                        }}
                      >
                        <span>
                          <strong>{device.deviceName || device.workspaceId.slice(0, 8)}</strong>{" "}
                          <span style={{ color: "var(--fg-muted)" }}>{device.platform ?? ""}</span>
                        </span>
                        <ConsoleBadge tone={badge.tone}>{badge.label}</ConsoleBadge>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        ) : null}
      </ConsoleDrawer>

      {/* Edit Role & Status Dialog */}
      <ConsoleDialog
        description={
          editTarget ? `${editTarget.displayName} (${userPrimaryContact(editTarget)})` : undefined
        }
        dismissible={!editSaving}
        footer={
          <>
            <ConsoleButton
              disabled={editSaving}
              onClick={() => setEditTarget(null)}
              variant="secondary"
            >
              取消
            </ConsoleButton>
            <ConsoleButton
              disabled={editSaving}
              onClick={saveUserChanges}
              variant={editStatus === "disabled" ? "danger" : "primary"}
            >
              {editSaving ? <Loader2 className="spin" size={14} /> : null}
              保存变更
            </ConsoleButton>
          </>
        }
        onOpenChange={(open) => {
          if (!open && !editSaving) setEditTarget(null);
        }}
        open={editTarget !== null}
        title="调整角色与账号状态"
      >
        <div className="console-form-stack">
          <ConsoleField label="角色">
            <ConsoleSelect
              ariaLabel="选择角色"
              disabled={editSaving}
              onValueChange={(next) => setEditRole(next as RollUserRole)}
              options={EDIT_ROLE_OPTIONS}
              value={editRole}
            />
          </ConsoleField>
          <ConsoleField label="账号状态">
            <ConsoleSelect
              ariaLabel="选择账号状态"
              disabled={editSaving}
              onValueChange={(next) => setEditStatus(next as RollUserStatus)}
              options={EDIT_STATUS_OPTIONS}
              value={editStatus}
            />
          </ConsoleField>
          {editStatus === "disabled" ? (
            <ConsoleAlert tone="warning">
              禁用账号将立即吊销该用户在 Web、Roll CLI 与 Roll Desktop 上的全部活跃登录会话。
            </ConsoleAlert>
          ) : null}
          {editError ? <ConsoleAlert tone="error">{editError}</ConsoleAlert> : null}
        </div>
      </ConsoleDialog>

      {/* Confirm Generate Password Setup Link */}
      <ConfirmDialog
        confirmLabel="立即生成链接"
        description={
          setupConfirmUser
            ? `将为「${setupConfirmUser.displayName}」签发一条新的 7 天一次性${
                setupConfirmUser.hasPassword ? "重置密码" : "激活设密"
              }链接，并自动作废此前尚未使用的旧链接。`
            : undefined
        }
        onConfirm={confirmGenerateSetupLink}
        onOpenChange={(open) => {
          if (!open && !setupGenerating) setSetupConfirmUser(null);
        }}
        open={setupConfirmUser !== null}
        pending={setupGenerating}
        title="生成一次性设密链接"
        tone="primary"
      />

      {/* Generated Setup Link Result Dialog */}
      <ConsoleDialog
        description={
          setupResult
            ? `已为「${setupResult.displayName}」生成一次性链接，请私发给本人。明文仅展示此次，有效期至 ${formatDateTime(setupResult.expiresAt)}。`
            : undefined
        }
        footer={
          <>
            <ConsoleButton onClick={copySetupUrl} variant="primary">
              {copiedUrl ? <Check size={14} /> : <Copy size={14} />}
              {copiedUrl ? "已复制链接" : "一键复制链接"}
            </ConsoleButton>
            <ConsoleButton onClick={() => setSetupResult(null)} variant="secondary">
              完成
            </ConsoleButton>
          </>
        }
        onOpenChange={(open) => {
          if (!open) setSetupResult(null);
        }}
        open={setupResult !== null}
        title={
          setupResult?.purpose === "admin_reset"
            ? "一次性重置密码链接已就绪"
            : "一次性激活设密链接已就绪"
        }
      >
        {setupResult ? (
          <div className="console-copy-box">
            <div className="console-copy-box-head">
              <span>
                <KeyRound size={12} style={{ verticalAlign: "-1px", marginRight: 5 }} />
                一次性设密链接
              </span>
              <ConsoleBadge tone="warning">一次性有效</ConsoleBadge>
            </div>
            <pre className="console-copy-code">{setupResult.setupUrl}</pre>
          </div>
        ) : null}
      </ConsoleDialog>
    </section>
  );
}
