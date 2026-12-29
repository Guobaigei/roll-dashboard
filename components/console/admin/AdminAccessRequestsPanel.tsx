"use client";

import {
  AlertTriangle,
  ArrowUpRight,
  BellRing,
  Check,
  Copy,
  Inbox,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { ConsoleButton } from "@/components/console/ui/ConsoleButton";
import { ConsoleDialog } from "@/components/console/ui/ConsoleDialog";
import {
  ConsoleAlert,
  ConsoleBadge,
  ConsoleEmptyState,
  type ConsoleTone,
} from "@/components/console/ui/ConsoleFeedback";
import {
  ConsoleField,
  ConsoleInput,
  ConsoleSwitch,
} from "@/components/console/ui/ConsoleFormControls";
import { ConsolePagination } from "@/components/console/ui/ConsolePagination";
import { ConsoleSelect } from "@/components/console/ui/ConsoleSelect";
import { consoleToast } from "@/components/console/ui/ConsoleToast";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { formatAccessRequestSource } from "@/lib/access-requests/schemas";
import type { RollUserRole } from "@/lib/auth/identifier";
import type {
  AdminAccessRequestItem,
  AdminAccessRequestsPageResult,
  AdminAccessRequestsPageSummary,
  IssuedAccessRequestInvitationResult,
} from "@/lib/db/access-requests";
import { formatDateTime } from "@/lib/format/date-time";
import { createJsonLoader } from "@/lib/http/create-json-loader";
import { DEFAULT_PAGE_SIZE, type PaginationMeta } from "@/lib/http/pagination";
import { readApiError } from "@/lib/http/read-api-error";

const fetchAccessRequestsPageOnce =
  createJsonLoader<AdminAccessRequestsPageResult>("加载注册申请列表失败");
const fetchAccessRequestDetailOnce = createJsonLoader<{ request: AdminAccessRequestItem }>(
  "读取注册申请详情失败",
);

const STATUS_FILTER_OPTIONS = [
  { value: "all", label: "全部状态" },
  { value: "pending", label: "待处理" },
  { value: "approved", label: "已发码" },
  { value: "rejected", label: "已忽略" },
] as const;

const ROLE_OPTIONS = [
  { value: "user", label: "成员（推荐）" },
  { value: "operator", label: "运营" },
  { value: "admin", label: "管理员" },
] as const;

function buildAccessRequestsUrl(params: {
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
  return `/api/admin/access-requests?${search.toString()}`;
}

function requestStatusBadge(status: AdminAccessRequestItem["status"]): {
  label: string;
  tone: ConsoleTone;
} {
  if (status === "approved") return { label: "已发码", tone: "success" };
  if (status === "rejected") return { label: "已忽略", tone: "neutral" };
  return { label: "待处理", tone: "warning" };
}

function isIssuedInvitationStillActive(item: AdminAccessRequestItem): boolean {
  const inv = item.issuedInvitation;
  if (!inv) return false;
  if (inv.revokedAt) return false;
  if (inv.usedCount >= inv.maxUses) return false;
  return new Date(inv.expiresAt).getTime() > Date.now();
}

function issuedInvitationHint(item: AdminAccessRequestItem): string | null {
  const inv = item.issuedInvitation;
  if (!inv) return null;
  if (inv.revokedAt) return `${inv.codePrefix}-****（已吊销，可补发）`;
  if (inv.usedCount >= inv.maxUses)
    return `${inv.codePrefix}-****（已使用 ${inv.usedCount}/${inv.maxUses}）`;
  if (new Date(inv.expiresAt).getTime() <= Date.now()) {
    return `${inv.codePrefix}-****（已过期，可补发）`;
  }
  return `${inv.codePrefix}-****（有效 · 截至 ${formatDateTime(inv.expiresAt)}）`;
}

function defaultNoteForRequest(item: AdminAccessRequestItem): string {
  return [`${item.company} - ${item.name}`, item.wechatId ? `微信：${item.wechatId}` : null]
    .filter(Boolean)
    .join("｜")
    .slice(0, 240);
}

export function AdminAccessRequestsPanel({
  initialRequestId,
  refreshTrigger = 0,
  onSummaryChange,
  onInvitationIssued,
}: {
  initialRequestId?: string;
  refreshTrigger?: number;
  onSummaryChange?: (summary: AdminAccessRequestsPageSummary) => void;
  onInvitationIssued?: () => void;
}) {
  const [requests, setRequests] = useState<AdminAccessRequestItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const debouncedQuery = useDebouncedValue(query, 250, () => setPage(1));

  // Issue invitation modal state
  const [issueTarget, setIssueTarget] = useState<AdminAccessRequestItem | null>(null);
  const [issueRole, setIssueRole] = useState<RollUserRole>("user");
  const [bindPhone, setBindPhone] = useState(true);
  const [maxUses, setMaxUses] = useState("1");
  const [expiresInDays, setExpiresInDays] = useState("7");
  const [issueNote, setIssueNote] = useState("");
  const [issuing, setIssuing] = useState(false);
  const [issueError, setIssueError] = useState<string | null>(null);
  const [issuedResult, setIssuedResult] = useState<IssuedAccessRequestInvitationResult | null>(
    null,
  );
  const [copiedKey, setCopiedKey] = useState<"message" | "code" | "url" | null>(null);

  // Reject modal state
  const [rejectTarget, setRejectTarget] = useState<AdminAccessRequestItem | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const [notifyingId, setNotifyingId] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const reqSeqRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const openedInitialRef = useRef(false);
  const onSummaryChangeRef = useRef(onSummaryChange);
  onSummaryChangeRef.current = onSummaryChange;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const openIssueDialog = useCallback((item: AdminAccessRequestItem) => {
    setIssueTarget(item);
    setIssueRole("user");
    setBindPhone(true);
    setMaxUses("1");
    setExpiresInDays("7");
    setIssueNote(defaultNoteForRequest(item));
    setIssueError(null);
    setIssuedResult(null);
    setCopiedKey(null);
  }, []);

  const loadRequests = useCallback(
    async (
      params: { q: string; status: string; page: number; pageSize: number },
      isRefresh = false,
    ) => {
      const seq = ++reqSeqRef.current;
      if (isRefresh || hasLoadedOnceRef.current) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const body = await fetchAccessRequestsPageOnce(buildAccessRequestsUrl(params));
        if (!mountedRef.current || seq !== reqSeqRef.current) return;
        hasLoadedOnceRef.current = true;
        setRequests(body.requests);
        setPagination(body.pagination);
        onSummaryChangeRef.current?.(body.summary);
        if (body.pagination.page !== params.page) {
          setPage(body.pagination.page);
        }
      } catch (loadError) {
        if (!mountedRef.current || seq !== reqSeqRef.current) return;
        setError(loadError instanceof Error ? loadError.message : "加载注册申请列表失败");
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
    void loadRequests(
      { q: debouncedQuery, status: statusFilter, page, pageSize },
      refreshTrigger > 0,
    );
  }, [debouncedQuery, statusFilter, page, pageSize, refreshTrigger, loadRequests]);

  // Deep-link from Feishu card: ?tab=requests&requestId=<uuid>
  useEffect(() => {
    if (!initialRequestId || openedInitialRef.current) return;
    openedInitialRef.current = true;

    fetchAccessRequestDetailOnce(
      `/api/admin/access-requests/${encodeURIComponent(initialRequestId)}`,
    )
      .then((body) => {
        if (!mountedRef.current) return;
        openIssueDialog(body.request);
      })
      .catch((detailError) => {
        if (!mountedRef.current) return;
        consoleToast.error(
          detailError instanceof Error ? detailError.message : "未找到对应的注册申请记录",
        );
      });
  }, [initialRequestId, openIssueDialog]);

  async function submitIssueInvitation(event: FormEvent) {
    event.preventDefault();
    if (!issueTarget || issuing) return;

    const parsedMaxUses = Number.parseInt(maxUses, 10);
    const parsedDays = Number.parseInt(expiresInDays, 10);
    if (!Number.isInteger(parsedMaxUses) || parsedMaxUses < 1 || parsedMaxUses > 100) {
      setIssueError("最大使用次数需为 1–100 的整数");
      return;
    }
    if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 90) {
      setIssueError("有效天数需为 1–90 的整数");
      return;
    }

    setIssuing(true);
    setIssueError(null);

    try {
      const response = await fetch(
        `/api/admin/access-requests/${encodeURIComponent(issueTarget.id)}/issue-invitation`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            role: issueRole,
            bindPhone,
            maxUses: parsedMaxUses,
            expiresInDays: parsedDays,
            note: issueNote.trim() || undefined,
          }),
        },
      );

      if (!response.ok) {
        setIssueError(await readApiError(response));
        setIssuing(false);
        return;
      }

      const body = (await response.json()) as IssuedAccessRequestInvitationResult;
      setIssuedResult(body);
      setIssueTarget(body.request);
      setIssuing(false);
      consoleToast.success("专属邀请码已签发，可直接复制发码话术");
      onInvitationIssued?.();
      void loadRequests({ q: debouncedQuery, status: statusFilter, page, pageSize }, true);
    } catch {
      setIssueError("签发邀请码失败，请稍后重试");
      setIssuing(false);
    }
  }

  async function submitReject(event: FormEvent) {
    event.preventDefault();
    if (!rejectTarget || updatingStatusId) return;
    setUpdatingStatusId(rejectTarget.id);

    try {
      const response = await fetch(
        `/api/admin/access-requests/${encodeURIComponent(rejectTarget.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: "rejected",
            reviewNote: rejectReason.trim() || undefined,
          }),
        },
      );
      if (!response.ok) {
        throw new Error(await readApiError(response));
      }
      setRejectTarget(null);
      setRejectReason("");
      consoleToast.success("已将该申请标记为忽略");
      await loadRequests({ q: debouncedQuery, status: statusFilter, page, pageSize }, true);
    } catch (updateError) {
      consoleToast.error(updateError instanceof Error ? updateError.message : "操作失败");
    } finally {
      setUpdatingStatusId(null);
    }
  }

  async function restorePending(item: AdminAccessRequestItem) {
    if (updatingStatusId) return;
    setUpdatingStatusId(item.id);
    try {
      const response = await fetch(`/api/admin/access-requests/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "pending" }),
      });
      if (!response.ok) {
        throw new Error(await readApiError(response));
      }
      consoleToast.success("已恢复为待处理");
      await loadRequests({ q: debouncedQuery, status: statusFilter, page, pageSize }, true);
    } catch (updateError) {
      consoleToast.error(updateError instanceof Error ? updateError.message : "操作失败");
    } finally {
      setUpdatingStatusId(null);
    }
  }

  async function retryFeishuAlert(item: AdminAccessRequestItem) {
    if (notifyingId) return;
    setNotifyingId(item.id);
    try {
      const response = await fetch(
        `/api/admin/access-requests/${encodeURIComponent(item.id)}/notify-feishu`,
        {
          method: "POST",
        },
      );
      if (!response.ok) {
        throw new Error(await readApiError(response));
      }
      const body = (await response.json()) as {
        notified: boolean;
        error: string | null;
      };
      if (body.notified) {
        consoleToast.success("已重新推送飞书通知");
      } else {
        consoleToast.error(body.error ?? "飞书推送失败");
      }
      await loadRequests({ q: debouncedQuery, status: statusFilter, page, pageSize }, true);
    } catch (notifyError) {
      consoleToast.error(notifyError instanceof Error ? notifyError.message : "重推飞书通知失败");
    } finally {
      setNotifyingId(null);
    }
  }

  async function copyValue(value: string, key: "message" | "code" | "url", toastText: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      consoleToast.success(toastText);
    } catch {
      consoleToast.error("复制失败，请手动选中复制");
    }
  }

  const hasActiveFilters = query.trim().length > 0 || statusFilter !== "all";
  const activeInvitationOnTarget = issueTarget ? isIssuedInvitationStillActive(issueTarget) : false;

  return (
    <div className="console-form-stack">
      <div className="console-toolbar">
        <div className="console-toolbar-filters">
          <div className="console-search-box">
            <Search className="console-search-icon" size={15} />
            <ConsoleInput
              aria-label="搜索注册申请"
              onValueChange={setQuery}
              placeholder="按姓名、手机号、公司、微信号或需求搜索..."
              value={query}
            />
          </div>
          <div className="console-filter-select">
            <ConsoleSelect
              ariaLabel="按申请状态筛选"
              onValueChange={(next) => {
                setStatusFilter(next);
                setPage(1);
              }}
              options={STATUS_FILTER_OPTIONS}
              value={statusFilter}
            />
          </div>
        </div>
        <ConsoleButton
          disabled={refreshing || loading}
          onClick={() =>
            void loadRequests({ q: debouncedQuery, status: statusFilter, page, pageSize }, true)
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
          <p>正在加载注册申请...</p>
        </div>
      ) : requests.length === 0 ? (
        <ConsoleEmptyState
          action={
            hasActiveFilters ? (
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
            ) : undefined
          }
          description="客户通过 Desktop 扫码或 /apply 页面提交申请后，会实时出现在这里并同步推送飞书通知。"
          icon={<Inbox size={22} />}
          title="暂无注册申请"
        />
      ) : (
        <>
          <div className="console-table-wrap">
            <table className="console-table">
              <thead>
                <tr>
                  <th>申请人</th>
                  <th>公司与需求</th>
                  <th>状态 / 关联邀请码</th>
                  <th>飞书通知</th>
                  <th>提交时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((item) => {
                  const badge = requestStatusBadge(item.status);
                  const invHint = issuedInvitationHint(item);
                  const hasActiveInv = isIssuedInvitationStillActive(item);

                  return (
                    <tr key={item.id}>
                      <td>
                        <div className="console-cell-stack">
                          <strong>
                            {item.name}
                            {item.existingUser ? (
                              <span style={{ marginLeft: 6 }}>
                                <ConsoleBadge
                                  title={`已注册账号：${item.existingUser.displayName}`}
                                  tone="info"
                                >
                                  已有账号
                                </ConsoleBadge>
                              </span>
                            ) : null}
                          </strong>
                          <small className="console-mono">{item.phone}</small>
                          {item.wechatId ? <small>微信：{item.wechatId}</small> : null}
                        </div>
                      </td>
                      <td>
                        <div className="console-cell-stack">
                          <strong>{item.company}</strong>
                          <small>{formatAccessRequestSource(item.source)}</small>
                          {item.note ? (
                            <small title={item.note}>
                              {item.note.length > 48 ? `${item.note.slice(0, 48)}…` : item.note}
                            </small>
                          ) : null}
                        </div>
                      </td>
                      <td>
                        <div className="console-cell-stack">
                          <div>
                            <ConsoleBadge tone={badge.tone}>{badge.label}</ConsoleBadge>
                          </div>
                          {invHint ? <small>{invHint}</small> : null}
                          {item.status === "rejected" && item.reviewNote ? (
                            <small>原因：{item.reviewNote}</small>
                          ) : null}
                        </div>
                      </td>
                      <td className="console-nowrap">
                        {item.feishuLastError ? (
                          <div className="console-cell-stack">
                            <ConsoleBadge title={item.feishuLastError} tone="danger">
                              推送失败
                            </ConsoleBadge>
                            <ConsoleButton
                              disabled={notifyingId === item.id}
                              onClick={() => void retryFeishuAlert(item)}
                              size="sm"
                              variant="ghost"
                            >
                              <BellRing size={13} />
                              {notifyingId === item.id ? "重推中" : "重推"}
                            </ConsoleButton>
                          </div>
                        ) : item.feishuNotifiedAt ? (
                          <div className="console-cell-stack">
                            <ConsoleBadge tone="success">已推送</ConsoleBadge>
                            <small>{formatDateTime(item.feishuNotifiedAt)}</small>
                          </div>
                        ) : (
                          <ConsoleBadge tone="neutral">未推送</ConsoleBadge>
                        )}
                      </td>
                      <td className="console-nowrap">
                        <div className="console-cell-stack">
                          <span>{formatDateTime(item.createdAt)}</span>
                          {item.submissionCount > 1 ? (
                            <small>已提交 {item.submissionCount} 次</small>
                          ) : null}
                        </div>
                      </td>
                      <td className="console-nowrap">
                        <div className="console-row-actions">
                          <ConsoleButton
                            onClick={() => openIssueDialog(item)}
                            size="sm"
                            variant={hasActiveInv ? "ghost" : "primary"}
                          >
                            <KeyRound size={14} />
                            {hasActiveInv
                              ? "详情"
                              : item.status === "approved"
                                ? "补发码"
                                : "一键发码"}
                          </ConsoleButton>
                          {item.status === "pending" ? (
                            <ConsoleButton
                              disabled={updatingStatusId === item.id}
                              onClick={() => {
                                setRejectTarget(item);
                                setRejectReason("");
                              }}
                              size="sm"
                              variant="ghost"
                            >
                              <XCircle size={14} />
                              忽略
                            </ConsoleButton>
                          ) : item.status === "rejected" ? (
                            <ConsoleButton
                              disabled={updatingStatusId === item.id}
                              onClick={() => void restorePending(item)}
                              size="sm"
                              variant="ghost"
                            >
                              <RotateCcw size={14} />
                              恢复
                            </ConsoleButton>
                          ) : null}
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

      {/* Issue Invitation / Detail Dialog */}
      <ConsoleDialog
        description={
          issuedResult
            ? "邀请码明文仅展示一次，建议直接复制完整发码话术发送给客户。"
            : issueTarget
              ? `${issueTarget.company} · ${formatAccessRequestSource(issueTarget.source)}`
              : undefined
        }
        dismissible={!issuing}
        footer={
          issuedResult ? (
            <ConsoleButton onClick={() => setIssueTarget(null)} variant="primary">
              完成
            </ConsoleButton>
          ) : activeInvitationOnTarget ? (
            <ConsoleButton onClick={() => setIssueTarget(null)} variant="secondary">
              关闭
            </ConsoleButton>
          ) : (
            <>
              <ConsoleButton
                disabled={issuing}
                onClick={() => setIssueTarget(null)}
                variant="secondary"
              >
                取消
              </ConsoleButton>
              <ConsoleButton
                disabled={issuing}
                form="issue-access-request-form"
                type="submit"
                variant="primary"
              >
                {issuing ? <Loader2 className="spin" size={14} /> : <Send size={14} />}
                确认签发邀请码
              </ConsoleButton>
            </>
          )
        }
        onOpenChange={(open) => {
          if (!open && !issuing) {
            setIssueTarget(null);
            setIssuedResult(null);
          }
        }}
        open={issueTarget !== null}
        size="lg"
        title={
          issuedResult
            ? "专属邀请码已签发"
            : issueTarget
              ? `审批发码 · ${issueTarget.name}`
              : "审批发码"
        }
      >
        {issuedResult ? (
          <div className="console-form-stack">
            <ConsoleAlert tone="success">
              已为 <strong>{issuedResult.request.name}</strong>（{issuedResult.request.phone}
              ）签发专属邀请码，并已自动将该申请标记为「已发码」。
            </ConsoleAlert>

            <div className="console-copy-box">
              <div className="console-copy-box-head">
                <span>发给客户的完整话术（推荐一键复制）</span>
                <ConsoleButton
                  onClick={() =>
                    void copyValue(issuedResult.shareMessage, "message", "已复制完整发码话术")
                  }
                  size="sm"
                  variant="primary"
                >
                  {copiedKey === "message" ? <Check size={13} /> : <Copy size={13} />}
                  {copiedKey === "message" ? "已复制" : "复制发码话术"}
                </ConsoleButton>
              </div>
              <pre className="console-copy-code">{issuedResult.shareMessage}</pre>
            </div>

            <div className="console-copy-box">
              <div className="console-copy-box-head">
                <span>邀请码</span>
                <ConsoleButton
                  onClick={() => void copyValue(issuedResult.inviteCode, "code", "已复制邀请码")}
                  size="sm"
                  variant="secondary"
                >
                  {copiedKey === "code" ? <Check size={13} /> : <Copy size={13} />}
                  {copiedKey === "code" ? "已复制" : "复制邀请码"}
                </ConsoleButton>
              </div>
              <pre className="console-copy-code">{issuedResult.inviteCode}</pre>
            </div>

            <div className="console-copy-box">
              <div className="console-copy-box-head">
                <span>快速注册链接</span>
                <ConsoleButton
                  onClick={() => void copyValue(issuedResult.registerUrl, "url", "已复制注册链接")}
                  size="sm"
                  variant="secondary"
                >
                  {copiedKey === "url" ? <Check size={13} /> : <Copy size={13} />}
                  {copiedKey === "url" ? "已复制" : "复制链接"}
                </ConsoleButton>
              </div>
              <pre className="console-copy-code">{issuedResult.registerUrl}</pre>
            </div>
          </div>
        ) : issueTarget ? (
          <div className="console-form-stack">
            <section className="console-detail-section">
              <h3>客户申请资料</h3>
              <dl className="console-kv-list">
                <div>
                  <dt>姓名</dt>
                  <dd>{issueTarget.name}</dd>
                </div>
                <div>
                  <dt>手机号</dt>
                  <dd className="console-mono">{issueTarget.phone}</dd>
                </div>
                <div>
                  <dt>公司 / 团队</dt>
                  <dd>{issueTarget.company}</dd>
                </div>
                <div>
                  <dt>微信号</dt>
                  <dd>{issueTarget.wechatId || "未填写"}</dd>
                </div>
                <div>
                  <dt>来源渠道</dt>
                  <dd>{formatAccessRequestSource(issueTarget.source)}</dd>
                </div>
                <div>
                  <dt>提交时间</dt>
                  <dd>{formatDateTime(issueTarget.createdAt)}</dd>
                </div>
              </dl>
              {issueTarget.note ? (
                <div className="console-grant-detail-note">
                  <span>业务需求 / 备注</span>
                  <p>{issueTarget.note}</p>
                </div>
              ) : null}
            </section>

            {issueTarget.existingUser ? (
              <ConsoleAlert tone="warning">
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    flexWrap: "wrap",
                  }}
                >
                  <span>
                    <AlertTriangle size={14} style={{ verticalAlign: "-2px", marginRight: 6 }} />
                    该手机号已在 Roll 注册（账号：
                    <strong>{issueTarget.existingUser.displayName}</strong>
                    ，状态：{issueTarget.existingUser.status === "active" ? "活跃" : "已禁用"}
                    ）。可直接提醒客户登录，或在用户管理签发重置密码链接。
                  </span>
                  <Link
                    className="console-btn"
                    data-size="sm"
                    data-variant="secondary"
                    href="/console/admin/users"
                  >
                    前往用户管理
                    <ArrowUpRight size={13} />
                  </Link>
                </div>
              </ConsoleAlert>
            ) : null}

            {activeInvitationOnTarget ? (
              <ConsoleAlert tone="info">
                该申请已签发有效邀请码（
                <strong>{issueTarget.issuedInvitation?.codePrefix}-****</strong>
                ，有效期至 {formatDateTime(issueTarget.issuedInvitation?.expiresAt)}
                ）。如需重新补发，请先在「邀请码列表」吊销旧码。
              </ConsoleAlert>
            ) : (
              <form
                className="console-form-stack"
                id="issue-access-request-form"
                onSubmit={(event) => void submitIssueInvitation(event)}
              >
                <div className="console-form-grid">
                  <ConsoleField label="授予角色">
                    <ConsoleSelect
                      ariaLabel="选择授予角色"
                      disabled={issuing}
                      onValueChange={(value) => setIssueRole(value as RollUserRole)}
                      options={ROLE_OPTIONS}
                      value={issueRole}
                    />
                  </ConsoleField>
                  <ConsoleField label="有效天数（1–90 天）">
                    <ConsoleInput
                      disabled={issuing}
                      inputMode="numeric"
                      onValueChange={setExpiresInDays}
                      value={expiresInDays}
                    />
                  </ConsoleField>
                  <ConsoleField label="最大使用次数（1–100）">
                    <ConsoleInput
                      disabled={issuing}
                      inputMode="numeric"
                      onValueChange={setMaxUses}
                      value={maxUses}
                    />
                  </ConsoleField>
                  <ConsoleField label="手机号绑定策略">
                    <div style={{ paddingTop: 6 }}>
                      <ConsoleSwitch
                        checked={bindPhone}
                        disabled={issuing}
                        label={`仅限 ${issueTarget.phone} 注册使用`}
                        onCheckedChange={setBindPhone}
                      />
                    </div>
                  </ConsoleField>
                </div>

                <ConsoleField label="邀请码备注">
                  <ConsoleInput
                    disabled={issuing}
                    onValueChange={setIssueNote}
                    placeholder="自动关联客户公司与姓名"
                    value={issueNote}
                  />
                </ConsoleField>

                {issueError ? <ConsoleAlert tone="error">{issueError}</ConsoleAlert> : null}
              </form>
            )}
          </div>
        ) : null}
      </ConsoleDialog>

      {/* Reject Access Request Dialog */}
      <ConsoleDialog
        description={
          rejectTarget
            ? `将「${rejectTarget.name}（${rejectTarget.company}）」的申请标记为已忽略，后续可随时恢复为待处理。`
            : undefined
        }
        dismissible={!updatingStatusId}
        footer={
          <>
            <ConsoleButton
              disabled={Boolean(updatingStatusId)}
              onClick={() => setRejectTarget(null)}
              variant="secondary"
            >
              取消
            </ConsoleButton>
            <ConsoleButton
              disabled={Boolean(updatingStatusId)}
              form="reject-access-request-form"
              type="submit"
              variant="danger"
            >
              {updatingStatusId ? <Loader2 className="spin" size={14} /> : <XCircle size={14} />}
              确认忽略
            </ConsoleButton>
          </>
        }
        onOpenChange={(open) => {
          if (!open && !updatingStatusId) setRejectTarget(null);
        }}
        open={rejectTarget !== null}
        title="忽略此条申请"
      >
        <form
          className="console-form-stack"
          id="reject-access-request-form"
          onSubmit={(event) => void submitReject(event)}
        >
          <ConsoleField label="忽略原因（选填）">
            <ConsoleInput
              disabled={Boolean(updatingStatusId)}
              onValueChange={setRejectReason}
              placeholder="例如：内部测试 / 重复申请 / 暂不符合开通范围"
              value={rejectReason}
            />
          </ConsoleField>
        </form>
      </ConsoleDialog>
    </div>
  );
}
