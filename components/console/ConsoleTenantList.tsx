"use client";

import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Braces,
  Building2,
  Clock3,
  Database,
  History,
  Inbox,
  Laptop,
  Loader2,
  Search,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";

import { ConsoleButton } from "@/components/console/ui/ConsoleButton";
import { ConsoleDrawer } from "@/components/console/ui/ConsoleDrawer";
import {
  ConsoleAlert,
  ConsoleBadge,
  ConsoleEmptyState,
} from "@/components/console/ui/ConsoleFeedback";
import { ConsoleInput } from "@/components/console/ui/ConsoleFormControls";
import { ConsolePagination } from "@/components/console/ui/ConsolePagination";
import { consoleTenantApiUrl, consoleTenantPageUrl } from "@/lib/console/tenant-links";
import type {
  ConsoleAccessibleTenant,
  ConsoleTenantListResponse,
} from "@/lib/console/tenant-types";
import { formatBrandSyncIssue, formatTenantStatus } from "@/lib/format/console-labels";
import { formatDateTime } from "@/lib/format/date-time";
import { createJsonLoader } from "@/lib/http/create-json-loader";
import { buildPaginationMeta, DEFAULT_PAGE_SIZE } from "@/lib/http/pagination";
import type { BrandSyncRunSlice, BrandSyncRunsResponse, Tenant } from "@/lib/reply-authority/types";

const fetchTenantListOnce = createJsonLoader<ConsoleTenantListResponse>("租户数据请求失败");
const fetchTenantHistoryOnce = createJsonLoader<BrandSyncRunsResponse>("操作记录请求失败");

function bindingCount(tenant: Tenant) {
  return tenant.bindings?.zhipinRecruiters?.length ?? 0;
}

function tenantDisplayName(tenant: Tenant) {
  return tenant.displayName || tenant.tenantId;
}

function statusLabel(status: string) {
  const normalized = status.toLowerCase();
  if (normalized === "partial_failed") return "部分失败";
  if (normalized.includes("success")) return "成功";
  if (normalized.includes("fail")) return "失败";
  if (normalized.includes("skip")) return "已跳过";
  if (normalized.includes("running") || normalized.includes("pending")) return "执行中";
  return status;
}

function statusClass(status: string) {
  const normalized = status.toLowerCase();
  if (normalized === "partial_failed") return "is-partial";
  if (normalized.includes("success")) return "is-success";
  if (normalized.includes("fail")) return "is-failed";
  if (normalized.includes("skip")) return "is-skipped";
  return "is-running";
}

function triggerLabel(trigger: string) {
  if (trigger === "manual") return "手动同步";
  if (trigger === "scheduled") return "自动同步";
  return trigger;
}

function formatDuration(durationMs: number | null | undefined) {
  if (typeof durationMs !== "number" || !Number.isFinite(durationMs)) {
    return "耗时未知";
  }
  if (durationMs < 1000) {
    return `${durationMs}ms`;
  }
  const seconds = durationMs / 1000;
  return `${seconds >= 10 ? seconds.toFixed(0) : seconds.toFixed(1)}s`;
}

function formatRunTime(value: string | null | undefined) {
  return value ? formatDateTime(value) : "未返回";
}

function countSuccessfulRuns(runs: BrandSyncRunSlice[]) {
  return runs.filter((run) => statusClass(run.tenantResult.status) === "is-success").length;
}

export function ConsoleTenantList({ isAdmin = false }: { isAdmin?: boolean } = {}) {
  const [data, setData] = useState<ConsoleTenantListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [historyTenant, setHistoryTenant] = useState<ConsoleAccessibleTenant | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  useEffect(() => {
    let cancelled = false;

    fetchTenantListOnce("/api/console/tenants")
      .then((body) => {
        if (!cancelled) setData(body);
      })
      .catch((loadError) => {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : "租户数据请求失败");
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const filteredTenants = useMemo(() => {
    const tenants = data?.tenants ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return tenants;
    return tenants.filter((tenant) =>
      `${tenantDisplayName(tenant)} ${tenant.tenantId}`.toLowerCase().includes(q),
    );
  }, [data, searchQuery]);

  const pagination = useMemo(
    () => buildPaginationMeta(filteredTenants.length, page, pageSize),
    [filteredTenants.length, page, pageSize],
  );

  const visibleTenants = useMemo(() => {
    const start = (pagination.page - 1) * pagination.pageSize;
    return filteredTenants.slice(start, start + pagination.pageSize);
  }, [filteredTenants, pagination.page, pagination.pageSize]);

  if (error) {
    return (
      <section className="console-page" aria-labelledby="console-tenants-title">
        <header className="console-page-header">
          <div className="console-page-header-copy">
            <h1 id="console-tenants-title">我的租户</h1>
          </div>
        </header>
        <ConsoleAlert tone="error">{error}</ConsoleAlert>
      </section>
    );
  }

  if (!data) {
    return (
      <section className="console-page" aria-labelledby="console-tenants-title">
        <header className="console-page-header">
          <div className="console-page-header-copy">
            <h1 id="console-tenants-title">我的租户</h1>
            <p>基于统一 Roll 账号授权自动签发短期凭证访问业务租户配置。</p>
          </div>
        </header>
        <div className="console-empty-card">
          <Loader2 className="spin" size={20} />
          <p>正在读取已授权租户...</p>
        </div>
      </section>
    );
  }

  return (
    <section className="console-page" aria-labelledby="console-tenants-title">
      <header className="console-page-header">
        <div className="console-page-header-copy">
          <h1 id="console-tenants-title">我的租户</h1>
          <p>已合并当前账号的全部有效租户授权，无需再手工配置客户端令牌。</p>
        </div>
        <div className="console-metrics">
          <div className="console-metric-card">
            <strong>{data.tenants.length}</strong>
            <span>可用租户</span>
          </div>
          <div className="console-metric-card">
            <strong>{data.grantedTenantCount}</strong>
            <span>已授权租户</span>
          </div>
        </div>
      </header>

      {data.missingReadScope ? (
        <ConsoleAlert tone="warning">
          当前账号已获得 {data.grantedTenantCount} 个租户授权，但缺少{" "}
          <code>tenant-config:read</code> 权限，暂无法拉取租户列表。请联系管理员补充权限。
        </ConsoleAlert>
      ) : null}

      {data.unavailableTenantIds.length > 0 ? (
        <ConsoleAlert tone="warning">
          以下已授权租户暂未在 Reply Authority 返回（可能未初始化或已下线）：
          {data.unavailableTenantIds.join("、")}
        </ConsoleAlert>
      ) : null}

      {data.grantedTenantCount === 0 ? (
        <ConsoleEmptyState
          action={
            <div className="console-row-actions">
              {isAdmin ? (
                <Link className="console-btn" data-variant="primary" href="/console/admin/grants">
                  <ShieldCheck size={14} />
                  前往租户授权
                </Link>
              ) : null}
              <Link
                className="console-btn"
                data-variant={isAdmin ? "secondary" : "primary"}
                href="/console/devices"
              >
                <Laptop size={14} />
                前往我的设备
              </Link>
            </div>
          }
          description="当前账号尚未分配业务租户授权。如果你只需使用 CLI、桌面端或本机设备，可直接前往「我的设备」；如需管理招聘租户，请联系管理员开通授权。"
          icon={<Building2 size={24} />}
          title="暂未开通租户权限"
        />
      ) : data.tenants.length === 0 && !data.missingReadScope ? (
        <ConsoleEmptyState
          description="已授权租户目前均未返回配置信息，请稍后重试或联系管理员核对租户 ID。"
          icon={<Inbox size={24} />}
          title="暂无可展示租户"
        />
      ) : data.tenants.length > 0 ? (
        <>
          <div className="console-toolbar">
            <div className="console-toolbar-filters">
              <div className="console-search-box">
                <Search className="console-search-icon" size={15} />
                <ConsoleInput
                  aria-label="搜索租户"
                  onValueChange={(next) => {
                    setSearchQuery(next);
                    setPage(1);
                  }}
                  placeholder="按租户名称或 tenantId 搜索..."
                  value={searchQuery}
                />
              </div>
            </div>
          </div>

          {filteredTenants.length === 0 ? (
            <ConsoleEmptyState
              action={
                <ConsoleButton
                  onClick={() => {
                    setSearchQuery("");
                    setPage(1);
                  }}
                  size="sm"
                  variant="secondary"
                >
                  清除搜索
                </ConsoleButton>
              }
              description="没有匹配当前关键词的租户。"
              icon={<Inbox size={20} />}
              title="未找到匹配租户"
            />
          ) : (
            <>
              <div className="console-table-wrap">
                <table className="console-table">
                  <thead>
                    <tr>
                      <th>租户</th>
                      <th>状态</th>
                      <th>同步时间</th>
                      <th>BOSS 绑定</th>
                      <th>权限范围</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleTenants.map((tenant) => {
                      const tenantStatus = formatTenantStatus(tenant.status, tenant.ready);
                      return (
                        <tr key={tenant.tenantId}>
                          <td className="console-nowrap">
                            <div className="console-cell-stack">
                              <strong>{tenantDisplayName(tenant)}</strong>
                              <small className="console-mono">{tenant.tenantId}</small>
                            </div>
                          </td>
                          <td className="console-nowrap">
                            <ConsoleBadge tone={tenantStatus.tone}>
                              {tenantStatus.label}
                            </ConsoleBadge>
                          </td>
                          <td className="console-nowrap">{formatDateTime(tenant.syncedAt)}</td>
                          <td className="console-nowrap">
                            <ConsoleBadge tone="neutral">{bindingCount(tenant)}</ConsoleBadge>
                          </td>
                          <td>
                            <div className="console-scope-chips">
                              <ConsoleBadge tone={tenant.access.canWrite ? "accent" : "neutral"}>
                                <ShieldCheck size={12} />
                                {tenant.access.canWrite ? "配置可写" : "配置只读"}
                              </ConsoleBadge>
                              {tenant.access.canSyncBrand ? (
                                <ConsoleBadge tone="info">品牌同步</ConsoleBadge>
                              ) : null}
                              {tenant.access.canReadReplyPolicy ? (
                                <ConsoleBadge
                                  tone={tenant.access.canWriteReplyPolicy ? "success" : "neutral"}
                                >
                                  {tenant.access.canWriteReplyPolicy ? "策略可写" : "策略只读"}
                                </ConsoleBadge>
                              ) : null}
                            </div>
                          </td>
                          <td className="console-nowrap">
                            <div className="console-row-actions">
                              <Link
                                className="console-btn"
                                data-size="sm"
                                data-variant="ghost"
                                href={consoleTenantPageUrl(tenant.tenantId)}
                              >
                                <ArrowUpRight size={14} />
                                配置详情
                              </Link>
                              {tenant.access.canReadReplyPolicy ? (
                                <Link
                                  className="console-btn"
                                  data-size="sm"
                                  data-variant="ghost"
                                  href={consoleTenantPageUrl(tenant.tenantId, "reply-policy")}
                                >
                                  <Braces size={14} />
                                  回复策略
                                </Link>
                              ) : (
                                <ConsoleButton
                                  disabled
                                  size="sm"
                                  title="当前账号缺少 reply-policy:read 权限"
                                  variant="ghost"
                                >
                                  <Braces size={14} />
                                  回复策略
                                </ConsoleButton>
                              )}
                              <ConsoleButton
                                disabled={!tenant.access.canReadBrandSync}
                                onClick={() => setHistoryTenant(tenant)}
                                size="sm"
                                title={
                                  tenant.access.canReadBrandSync
                                    ? "查看同步记录"
                                    : "当前账号缺少查看同步历史权限"
                                }
                                variant="ghost"
                              >
                                <History size={14} />
                                同步记录
                              </ConsoleButton>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {filteredTenants.length > pageSize || pagination.page > 1 ? (
                <ConsolePagination
                  onPageChange={setPage}
                  onPageSizeChange={(nextSize) => {
                    setPageSize(nextSize);
                    setPage(1);
                  }}
                  pagination={pagination}
                />
              ) : null}
            </>
          )}
        </>
      ) : null}

      <TenantHistoryDrawer
        onOpenChange={(open) => {
          if (!open) setHistoryTenant(null);
        }}
        tenant={historyTenant}
      />
    </section>
  );
}

function TenantHistoryDrawer({
  tenant,
  onOpenChange,
}: {
  tenant: ConsoleAccessibleTenant | null;
  onOpenChange: (open: boolean) => void;
}) {
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const detailRef = useRef<HTMLElement | null>(null);
  const [runs, setRuns] = useState<BrandSyncRunSlice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!tenant) {
      setRuns([]);
      setSelectedRunId(null);
      setError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setSelectedRunId(null);

    fetchTenantHistoryOnce(consoleTenantApiUrl(tenant.tenantId, "brand-sync-runs"))
      .then((body) => {
        if (!cancelled) {
          setRuns(body.runs);
        }
      })
      .catch((loadError) => {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : "操作记录请求失败");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [tenant]);

  const selectedRun = runs.find((run) => run.runId === selectedRunId) ?? runs[0] ?? null;
  const successfulRuns = countSuccessfulRuns(runs);

  function handleSelectRun(runId: string) {
    setSelectedRunId(runId);
    if (detailRef.current) {
      detailRef.current.scrollTop = 0;
    }
  }

  return (
    <ConsoleDrawer
      description={tenant ? `${tenantDisplayName(tenant)} · ${tenant.tenantId}` : undefined}
      headerExtra={<p className="console-page-eyebrow">同步记录</p>}
      onOpenChange={onOpenChange}
      open={tenant !== null}
      side="right"
      title="同步操作记录"
    >
      {loading ? (
        <div className="console-empty-card">
          <Loader2 className="spin" size={18} />
          <p>正在读取同步记录...</p>
        </div>
      ) : error ? (
        <ConsoleAlert tone="error">{error}</ConsoleAlert>
      ) : runs.length === 0 ? (
        <ConsoleEmptyState
          description="该租户暂未产生品牌/门店同步记录。"
          icon={<Inbox size={20} />}
          title="暂无同步记录"
        />
      ) : selectedRun ? (
        <div className="console-history-shell">
          <div className="operator-history-summary">
            <span>
              <strong>{runs.length}</strong>
              <small>记录总数</small>
            </span>
            <span>
              <strong>{successfulRuns}</strong>
              <small>成功同步</small>
            </span>
            <span>
              <strong>
                {formatRunTime(runs[0]?.tenantResult.syncedAt ?? runs[0]?.finishedAt)}
              </strong>
              <small>最近完成</small>
            </span>
          </div>

          <div className="operator-history-workspace">
            <div className="operator-history-rail">
              {runs.map((run) => {
                const issue = formatBrandSyncIssue(run.tenantResult);
                const selected = run.runId === selectedRun.runId;

                return (
                  <button
                    aria-pressed={selected}
                    className={`operator-history-run ${statusClass(run.tenantResult.status)}${
                      selected ? " is-selected" : ""
                    }`}
                    key={run.runId}
                    onClick={() => handleSelectRun(run.runId)}
                    type="button"
                  >
                    <span className="operator-history-run-top">
                      <strong>{statusLabel(run.tenantResult.status)}</strong>
                      <em>{triggerLabel(run.trigger)}</em>
                    </span>
                    <span className="operator-history-run-meta">
                      <span>
                        <Clock3 size={13} />
                        {formatRunTime(run.startedAt)}
                      </span>
                      <span>{formatDuration(run.durationMs)}</span>
                    </span>
                    <span className="operator-history-stats">
                      <span>品牌 {run.tenantResult.brands ?? "-"}</span>
                      <span>门店 {run.tenantResult.stores ?? "-"}</span>
                      <span>职位 {run.tenantResult.positions ?? "-"}</span>
                    </span>
                    {issue ? (
                      <span className="operator-history-run-issue" title={issue}>
                        {issue}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <OperationRunDetail detailRef={detailRef} run={selectedRun} />
          </div>
        </div>
      ) : null}
    </ConsoleDrawer>
  );
}

function OperationRunDetail({
  detailRef,
  run,
}: {
  detailRef: RefObject<HTMLElement | null>;
  run: BrandSyncRunSlice;
}) {
  const issue = formatBrandSyncIssue(run.tenantResult);
  const aliases = run.tenantResult.brandAliases ?? [];

  return (
    <article
      className={`operator-history-detail ${statusClass(run.tenantResult.status)}`}
      ref={detailRef}
    >
      <div className="operator-history-detail-head">
        <span>
          <p className="eyebrow">执行详情</p>
          <h3>{statusLabel(run.tenantResult.status)}</h3>
        </span>
        <strong>{triggerLabel(run.trigger)}</strong>
      </div>

      <div className="operator-history-detail-metrics">
        <span>
          <strong>{run.tenantResult.brands ?? "-"}</strong>
          <small>品牌</small>
        </span>
        <span>
          <strong>{run.tenantResult.stores ?? "-"}</strong>
          <small>门店</small>
        </span>
        <span>
          <strong>{run.tenantResult.positions ?? "-"}</strong>
          <small>职位</small>
        </span>
      </div>

      <dl className="operator-history-detail-list">
        <div>
          <dt>
            <Activity size={14} />
            运行状态
          </dt>
          <dd>
            批次 {statusLabel(run.status)} / 租户 {statusLabel(run.tenantResult.status)}
          </dd>
        </div>
        <div>
          <dt>
            <Clock3 size={14} />
            开始时间
          </dt>
          <dd>{formatRunTime(run.tenantResult.startedAt ?? run.startedAt)}</dd>
        </div>
        <div>
          <dt>
            <Clock3 size={14} />
            完成时间
          </dt>
          <dd>{formatRunTime(run.tenantResult.finishedAt ?? run.finishedAt)}</dd>
        </div>
        <div>
          <dt>
            <BarChart3 size={14} />
            执行耗时
          </dt>
          <dd>{formatDuration(run.tenantResult.durationMs ?? run.durationMs)}</dd>
        </div>
        <div>
          <dt>
            <Database size={14} />
            数据来源
          </dt>
          <dd>{run.tenantResult.source ?? "未返回"}</dd>
        </div>
        <div>
          <dt>
            <Database size={14} />
            同步时间
          </dt>
          <dd>{formatRunTime(run.tenantResult.syncedAt)}</dd>
        </div>
      </dl>

      <div className="operator-history-detail-section">
        <span className="operator-history-section-title">品牌别名</span>
        {aliases.length > 0 ? (
          <div className="operator-history-aliases">
            {aliases.map((alias) => (
              <span key={alias}>{alias}</span>
            ))}
          </div>
        ) : (
          <p>本次记录未返回品牌别名。</p>
        )}
      </div>

      {issue ? (
        <div className="operator-history-issue">
          <AlertTriangle size={15} />
          <span>{issue}</span>
        </div>
      ) : null}

      <div className="operator-history-run-id">
        <span>RUN_ID</span>
        <code>{run.runId}</code>
      </div>
    </article>
  );
}
