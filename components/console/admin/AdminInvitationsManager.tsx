"use client";

import { Check, Copy, Inbox, Loader2, Plus, RefreshCw, Search, Ticket, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { AdminAccessRequestsPanel } from "@/components/console/admin/AdminAccessRequestsPanel";
import { ConfirmDialog } from "@/components/console/ui/ConsoleAlertDialog";
import { ConsoleButton } from "@/components/console/ui/ConsoleButton";
import { ConsoleDialog } from "@/components/console/ui/ConsoleDialog";
import {
  ConsoleAlert,
  ConsoleBadge,
  ConsoleEmptyState,
  type ConsoleTone,
} from "@/components/console/ui/ConsoleFeedback";
import { ConsoleField, ConsoleInput } from "@/components/console/ui/ConsoleFormControls";
import { ConsolePagination } from "@/components/console/ui/ConsolePagination";
import { ConsoleSelect } from "@/components/console/ui/ConsoleSelect";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/console/ui/ConsoleTabs";
import { consoleToast } from "@/components/console/ui/ConsoleToast";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import type { RollUserRole } from "@/lib/auth/identifier";
import type {
  AdminAccessRequestsPageResult,
  AdminAccessRequestsPageSummary,
} from "@/lib/db/access-requests";
import type { AdminInvitationsPageResult, AdminInvitationsPageSummary } from "@/lib/db/invitations";
import type { InvitationSummary } from "@/lib/db/types";
import { formatDateTime } from "@/lib/format/date-time";
import { createJsonLoader } from "@/lib/http/create-json-loader";
import { DEFAULT_PAGE_SIZE, type PaginationMeta } from "@/lib/http/pagination";
import { readApiError } from "@/lib/http/read-api-error";

const fetchInvitationsPageOnce = createJsonLoader<AdminInvitationsPageResult>("加载邀请码失败");
const fetchRequestSummaryOnce =
  createJsonLoader<AdminAccessRequestsPageResult>("加载注册申请统计失败");

type InvitationsTab = "invitations" | "requests";

function buildInvitationsUrl(params: {
  q: string;
  status: string;
  page: number;
  pageSize: number;
}) {
  const search = new URLSearchParams();
  search.set("page", String(params.page));
  search.set("pageSize", String(params.pageSize));
  if (params.q.trim()) search.set("q", params.q.trim());
  if (params.status !== "all") search.set("status", params.status);
  return `/api/admin/invitations?${search.toString()}`;
}

const STATUS_FILTER_OPTIONS = [
  { value: "all", label: "全部状态" },
  { value: "active", label: "有效可用" },
  { value: "inactive", label: "已用完/过期/吊销" },
] as const;

const ROLE_OPTIONS = [
  { value: "user", label: "成员" },
  { value: "operator", label: "运营" },
  { value: "admin", label: "管理员" },
] as const;

type CreatedInvitationResult = {
  invitation: InvitationSummary;
  inviteCode: string;
  registerUrl: string;
};

function invitationState(item: InvitationSummary): {
  key: "active" | "exhausted" | "expired" | "revoked";
  label: string;
  tone: ConsoleTone;
} {
  if (item.revokedAt) return { key: "revoked", label: "已吊销", tone: "danger" };
  if (item.usedCount >= item.maxUses) return { key: "exhausted", label: "已用完", tone: "neutral" };
  if (new Date(item.expiresAt).getTime() <= Date.now()) {
    return { key: "expired", label: "已过期", tone: "warning" };
  }
  return { key: "active", label: "有效", tone: "success" };
}

function roleLabel(role: RollUserRole) {
  if (role === "admin") return "管理员";
  if (role === "operator") return "运营";
  return "成员";
}

export function AdminInvitationsManager({
  initialTab = "invitations",
  initialRequestId,
}: {
  initialTab?: InvitationsTab;
  initialRequestId?: string;
} = {}) {
  const [activeTab, setActiveTab] = useState<InvitationsTab>(initialTab);
  const [requestsRefreshTrigger, setRequestsRefreshTrigger] = useState(0);
  const [requestSummary, setRequestSummary] = useState<AdminAccessRequestsPageSummary>({
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
  });
  const [invitations, setInvitations] = useState<InvitationSummary[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    total: 0,
    totalPages: 1,
  });
  const [summary, setSummary] = useState<AdminInvitationsPageSummary>({
    total: 0,
    active: 0,
    inactive: 0,
    revoked: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const debouncedQuery = useDebouncedValue(query, 250, () => setPage(1));

  const [createOpen, setCreateOpen] = useState(false);
  const [role, setRole] = useState<RollUserRole>("user");
  const [boundPhone, setBoundPhone] = useState("");
  const [boundEmail, setBoundEmail] = useState("");
  const [maxUses, setMaxUses] = useState("1");
  const [expiresInDays, setExpiresInDays] = useState("7");
  const [note, setNote] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<CreatedInvitationResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<"code" | "url" | null>(null);

  const [revokeTarget, setRevokeTarget] = useState<InvitationSummary | null>(null);
  const [revoking, setRevoking] = useState(false);

  const mountedRef = useRef(true);
  const reqSeqRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadInvitations = useCallback(
    async (
      params: { q: string; status: string; page: number; pageSize: number },
      isRefresh = false,
    ) => {
      const seq = ++reqSeqRef.current;
      if (isRefresh || hasLoadedOnceRef.current) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const body = await fetchInvitationsPageOnce(buildInvitationsUrl(params));
        if (!mountedRef.current || seq !== reqSeqRef.current) return;
        hasLoadedOnceRef.current = true;
        setInvitations(body.invitations);
        setPagination(body.pagination);
        setSummary(body.summary);
        if (body.pagination.page !== params.page) {
          setPage(body.pagination.page);
        }
      } catch (loadError) {
        if (!mountedRef.current || seq !== reqSeqRef.current) return;
        setError(loadError instanceof Error ? loadError.message : "加载邀请码失败");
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
    void loadInvitations({ q: debouncedQuery, status: statusFilter, page, pageSize }, false);
  }, [debouncedQuery, statusFilter, page, pageSize, loadInvitations]);

  useEffect(() => {
    if (initialTab === "requests") return;
    let cancelled = false;
    fetchRequestSummaryOnce("/api/admin/access-requests?page=1&pageSize=1")
      .then((body) => {
        if (!cancelled) setRequestSummary(body.summary);
      })
      .catch(() => {
        // Ignore silent badge prefetch error; requests tab displays explicit errors when opened.
      });
    return () => {
      cancelled = true;
    };
  }, [initialTab]);

  const hasActiveFilters = query.trim().length > 0 || statusFilter !== "all";

  function openCreateDialog() {
    setRole("user");
    setBoundPhone("");
    setBoundEmail("");
    setMaxUses("1");
    setExpiresInDays("7");
    setNote("");
    setCreateError(null);
    setCreatedResult(null);
    setCopiedKey(null);
    setCreateOpen(true);
  }

  async function submitCreate(event: FormEvent) {
    event.preventDefault();
    if (creating) return;

    const parsedMaxUses = Number.parseInt(maxUses, 10);
    const parsedDays = Number.parseInt(expiresInDays, 10);
    if (!Number.isInteger(parsedMaxUses) || parsedMaxUses < 1 || parsedMaxUses > 100) {
      setCreateError("最大使用次数需为 1–100 的整数");
      return;
    }
    if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 90) {
      setCreateError("有效天数需为 1–90 的整数");
      return;
    }

    setCreating(true);
    setCreateError(null);

    try {
      const response = await fetch("/api/admin/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role,
          boundPhone: boundPhone.trim() || undefined,
          boundEmail: boundEmail.trim() || undefined,
          maxUses: parsedMaxUses,
          expiresInDays: parsedDays,
          note: note.trim() || undefined,
        }),
      });

      if (!response.ok) {
        setCreateError(await readApiError(response));
        setCreating(false);
        return;
      }

      const body = (await response.json()) as CreatedInvitationResult;
      setCreatedResult(body);
      setCreating(false);
      consoleToast.success("邀请码已创建");
      void loadInvitations({ q: debouncedQuery, status: statusFilter, page: 1, pageSize }, true);
      if (page !== 1) setPage(1);
    } catch {
      setCreateError("创建邀请码失败，请稍后重试");
      setCreating(false);
    }
  }

  async function copyText(value: string, key: "code" | "url") {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      consoleToast.success(key === "code" ? "已复制邀请码" : "已复制注册链接");
    } catch {
      consoleToast.error("复制失败，请手动选中复制");
    }
  }

  async function confirmRevoke() {
    if (!revokeTarget || revoking) return;
    setRevoking(true);

    try {
      const response = await fetch(
        `/api/admin/invitations/${encodeURIComponent(revokeTarget.id)}`,
        {
          method: "DELETE",
        },
      );
      if (!response.ok) {
        throw new Error(await readApiError(response));
      }
      setRevokeTarget(null);
      consoleToast.success("邀请码已吊销");
      setRequestsRefreshTrigger((current) => current + 1);
      await loadInvitations({ q: debouncedQuery, status: statusFilter, page, pageSize }, true);
    } catch (revokeError) {
      consoleToast.error(revokeError instanceof Error ? revokeError.message : "吊销邀请码失败");
    } finally {
      setRevoking(false);
    }
  }

  return (
    <section className="console-page" aria-labelledby="admin-invites-title">
      <header className="console-page-header">
        <div className="console-page-header-copy">
          <h1 id="admin-invites-title">邀请码与注册申请</h1>
          <p>
            当前注册采用邀请制。可在此处理客户扫码提交的开通申请并一键发码，或直接签发受控邀请码。
          </p>
        </div>
        <div className="console-metrics">
          <button
            className="console-metric-card console-metric-card-btn"
            data-active={activeTab === "requests" ? "true" : "false"}
            onClick={() => setActiveTab("requests")}
            title="点击查看待处理客户注册申请"
            type="button"
          >
            <strong>{requestSummary.pending}</strong>
            <span>待处理申请</span>
          </button>
          <div className="console-metric-card">
            <strong>{summary.active}</strong>
            <span>有效邀请码</span>
          </div>
          <div className="console-metric-card">
            <strong>{summary.total}</strong>
            <span>历史邀请码</span>
          </div>
        </div>
      </header>

      <Tabs
        onValueChange={(nextValue) => {
          if (nextValue === "invitations" || nextValue === "requests") {
            setActiveTab(nextValue);
          }
        }}
        value={activeTab}
      >
        <TabsList aria-label="邀请码与注册申请切换" className="console-tabs-list">
          <TabsTab className="console-tabs-tab" value="requests">
            <Inbox size={15} />
            <span>注册申请</span>
            {requestSummary.pending > 0 ? (
              <ConsoleBadge tone="accent">{requestSummary.pending}</ConsoleBadge>
            ) : null}
          </TabsTab>
          <TabsTab className="console-tabs-tab" value="invitations">
            <Ticket size={15} />
            <span>邀请码列表</span>
          </TabsTab>
        </TabsList>

        <TabsPanel className="console-tabs-panel" value="requests">
          <AdminAccessRequestsPanel
            initialRequestId={initialRequestId}
            onInvitationIssued={() => {
              void loadInvitations(
                { q: debouncedQuery, status: statusFilter, page: 1, pageSize },
                true,
              );
              if (page !== 1) setPage(1);
            }}
            onSummaryChange={setRequestSummary}
            refreshTrigger={requestsRefreshTrigger}
          />
        </TabsPanel>

        <TabsPanel className="console-tabs-panel" value="invitations">
          <div className="console-form-stack">
            <div className="console-toolbar">
              <div className="console-toolbar-filters">
                <div className="console-search-box">
                  <Search className="console-search-icon" size={15} />
                  <ConsoleInput
                    aria-label="搜索邀请码"
                    onValueChange={setQuery}
                    placeholder="按邀请码前缀、限定手机号、邮箱或备注搜索..."
                    value={query}
                  />
                </div>
                <div className="console-filter-select">
                  <ConsoleSelect
                    ariaLabel="按状态筛选"
                    onValueChange={(next) => {
                      setStatusFilter(next);
                      setPage(1);
                    }}
                    options={STATUS_FILTER_OPTIONS}
                    value={statusFilter}
                  />
                </div>
              </div>
              <div className="console-row-actions">
                <ConsoleButton
                  disabled={refreshing || loading}
                  onClick={() =>
                    void loadInvitations(
                      { q: debouncedQuery, status: statusFilter, page, pageSize },
                      true,
                    )
                  }
                  size="sm"
                  variant="ghost"
                >
                  <RefreshCw className={refreshing ? "spin" : undefined} size={14} />
                  刷新
                </ConsoleButton>
                <ConsoleButton onClick={openCreateDialog} size="sm" variant="primary">
                  <Plus size={14} />
                  新建邀请码
                </ConsoleButton>
              </div>
            </div>

            {error ? <ConsoleAlert tone="error">{error}</ConsoleAlert> : null}

            {loading ? (
              <div className="console-empty-card">
                <Loader2 className="spin" size={20} />
                <p>正在加载邀请码...</p>
              </div>
            ) : invitations.length === 0 ? (
              <ConsoleEmptyState
                action={
                  <div className="console-row-actions">
                    {hasActiveFilters ? (
                      <ConsoleButton
                        onClick={() => {
                          setQuery("");
                          setStatusFilter("all");
                          setPage(1);
                        }}
                        size="sm"
                        variant="secondary"
                      >
                        重置筛选
                      </ConsoleButton>
                    ) : null}
                    <ConsoleButton onClick={openCreateDialog} size="sm" variant="primary">
                      <Plus size={14} />
                      签发邀请码
                    </ConsoleButton>
                  </div>
                }
                description="暂无符合条件的邀请码记录。"
                icon={<Ticket size={22} />}
                title="暂无邀请码"
              />
            ) : (
              <>
                <div className="console-table-wrap">
                  <table className="console-table">
                    <thead>
                      <tr>
                        <th>邀请码前缀</th>
                        <th>授予角色</th>
                        <th>限定目标</th>
                        <th>使用次数</th>
                        <th>状态</th>
                        <th>有效期至</th>
                        <th>备注</th>
                        <th>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invitations.map((item) => {
                        const state = invitationState(item);
                        const target = [item.boundPhone, item.boundEmail]
                          .filter(Boolean)
                          .join(" / ");

                        return (
                          <tr key={item.id}>
                            <td>
                              <span className="console-code-chip">{item.codePrefix}-****</span>
                            </td>
                            <td>
                              <ConsoleBadge tone={item.role === "admin" ? "accent" : "info"}>
                                {roleLabel(item.role)}
                              </ConsoleBadge>
                            </td>
                            <td>{target || "不限"}</td>
                            <td>
                              {item.usedCount} / {item.maxUses}
                            </td>
                            <td>
                              <ConsoleBadge tone={state.tone}>{state.label}</ConsoleBadge>
                            </td>
                            <td className="console-nowrap">{formatDateTime(item.expiresAt)}</td>
                            <td>{item.note || "—"}</td>
                            <td className="console-nowrap">
                              <ConsoleButton
                                disabled={state.key !== "active"}
                                onClick={() => setRevokeTarget(item)}
                                size="sm"
                                variant="danger"
                              >
                                <Trash2 size={14} />
                                吊销
                              </ConsoleButton>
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
          </div>
        </TabsPanel>
      </Tabs>

      {/* Create Invitation Dialog */}
      <ConsoleDialog
        description={
          createdResult
            ? "邀请码明文仅显示一次，请立即复制邀请码或完整注册链接发送给受邀人。"
            : "创建后立即生效，可按需绑定指定手机号或邮箱防止转发滥用。"
        }
        dismissible={!creating}
        footer={
          createdResult ? (
            <ConsoleButton onClick={() => setCreateOpen(false)} variant="primary">
              完成
            </ConsoleButton>
          ) : (
            <>
              <ConsoleButton
                disabled={creating}
                onClick={() => setCreateOpen(false)}
                variant="secondary"
              >
                取消
              </ConsoleButton>
              <ConsoleButton
                disabled={creating}
                form="create-invitation-form"
                type="submit"
                variant="primary"
              >
                {creating ? <Loader2 className="spin" size={14} /> : <Plus size={14} />}
                生成邀请码
              </ConsoleButton>
            </>
          )
        }
        onOpenChange={(open) => {
          if (!open && !creating) setCreateOpen(false);
        }}
        open={createOpen}
        title={createdResult ? "邀请码已生成" : "新建邀请码"}
      >
        {createdResult ? (
          <div className="console-form-stack">
            <div className="console-copy-box">
              <div className="console-copy-box-head">
                <span>邀请码</span>
                <ConsoleButton
                  onClick={() => void copyText(createdResult.inviteCode, "code")}
                  size="sm"
                  variant="secondary"
                >
                  {copiedKey === "code" ? <Check size={13} /> : <Copy size={13} />}
                  {copiedKey === "code" ? "已复制" : "复制邀请码"}
                </ConsoleButton>
              </div>
              <pre className="console-copy-code">{createdResult.inviteCode}</pre>
            </div>
            <div className="console-copy-box">
              <div className="console-copy-box-head">
                <span>注册链接</span>
                <ConsoleButton
                  onClick={() => void copyText(createdResult.registerUrl, "url")}
                  size="sm"
                  variant="primary"
                >
                  {copiedKey === "url" ? <Check size={13} /> : <Copy size={13} />}
                  {copiedKey === "url" ? "已复制" : "复制注册链接"}
                </ConsoleButton>
              </div>
              <pre className="console-copy-code">{createdResult.registerUrl}</pre>
            </div>
          </div>
        ) : (
          <form className="console-form-stack" id="create-invitation-form" onSubmit={submitCreate}>
            <ConsoleField label="授予角色">
              <ConsoleSelect
                ariaLabel="授予角色"
                disabled={creating}
                onValueChange={(next) => setRole(next as RollUserRole)}
                options={ROLE_OPTIONS}
                value={role}
              />
            </ConsoleField>
            <div className="console-form-grid">
              <ConsoleField description="可选，留空则不限制手机号" label="限定手机号">
                <ConsoleInput
                  disabled={creating}
                  onValueChange={setBoundPhone}
                  placeholder="13800000000"
                  value={boundPhone}
                />
              </ConsoleField>
              <ConsoleField description="可选，留空则不限制邮箱" label="限定邮箱">
                <ConsoleInput
                  disabled={creating}
                  onValueChange={setBoundEmail}
                  placeholder="name@company.com"
                  type="email"
                  value={boundEmail}
                />
              </ConsoleField>
            </div>
            <div className="console-form-grid">
              <ConsoleField label="最大使用次数 (1–100)">
                <ConsoleInput
                  disabled={creating}
                  inputMode="numeric"
                  onValueChange={setMaxUses}
                  value={maxUses}
                />
              </ConsoleField>
              <ConsoleField label="有效天数 (1–90)">
                <ConsoleInput
                  disabled={creating}
                  inputMode="numeric"
                  onValueChange={setExpiresInDays}
                  value={expiresInDays}
                />
              </ConsoleField>
            </div>
            <ConsoleField label="备注（可选）">
              <ConsoleInput
                disabled={creating}
                onValueChange={setNote}
                placeholder="例如：成都业务组新运营"
                value={note}
              />
            </ConsoleField>
            {createError ? <ConsoleAlert tone="error">{createError}</ConsoleAlert> : null}
          </form>
        )}
      </ConsoleDialog>

      {/* Revoke Confirmation */}
      <ConfirmDialog
        confirmLabel="确认吊销"
        description={
          revokeTarget
            ? `吊销后邀请码「${revokeTarget.codePrefix}-****」将立即失效，不可再用于注册新账号。`
            : undefined
        }
        onConfirm={confirmRevoke}
        onOpenChange={(open) => {
          if (!open && !revoking) setRevokeTarget(null);
        }}
        open={revokeTarget !== null}
        pending={revoking}
        title="吊销邀请码"
        tone="danger"
      />
    </section>
  );
}
