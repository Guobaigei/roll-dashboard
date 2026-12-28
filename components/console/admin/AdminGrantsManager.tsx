"use client";

import { Check, Eye, Loader2, Plus, RefreshCw, Search, ShieldCheck, Trash2, X } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ConfirmDialog } from "@/components/console/ui/ConsoleAlertDialog";
import { ConsoleButton } from "@/components/console/ui/ConsoleButton";
import {
  Combobox,
  ComboboxChip,
  ComboboxChipRemove,
  ComboboxChips,
  ComboboxContent,
  ComboboxCreate,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxLabel,
  ComboboxList,
  ComboboxValue,
} from "@/components/console/ui/ConsoleCombobox";
import { ConsoleDialog } from "@/components/console/ui/ConsoleDialog";
import { ConsoleDrawer } from "@/components/console/ui/ConsoleDrawer";
import {
  ConsoleAlert,
  ConsoleBadge,
  ConsoleEmptyState,
} from "@/components/console/ui/ConsoleFeedback";
import {
  ConsoleCheckbox,
  ConsoleField,
  ConsoleInput,
  ConsoleSwitch,
} from "@/components/console/ui/ConsoleFormControls";
import { ConsolePagination } from "@/components/console/ui/ConsolePagination";
import { ConsoleSelect } from "@/components/console/ui/ConsoleSelect";
import { consoleToast } from "@/components/console/ui/ConsoleToast";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import {
  type EffectiveReplyAuthorityGrant,
  mergeEffectiveReplyAuthorityGrants,
  REPLY_AUTHORITY_AUTH_SCOPES,
  type ReplyAuthorityAuthScope,
  TENANT_ID_PATTERN,
} from "@/lib/auth/reply-authority-exchange";
import type {
  AdminGrantListItem,
  AdminTenantCatalogItem,
  AdminTenantCatalogResponse,
  AdminUserSummary,
} from "@/lib/console/admin-types";
import type { AdminGrantsPageResult } from "@/lib/db/reply-authority-grants";
import {
  formatRoleLabel,
  formatScopeLabel,
  REPLY_AUTHORITY_SCOPE_LABELS,
} from "@/lib/format/console-labels";
import { formatDateTime } from "@/lib/format/date-time";
import { createJsonLoader } from "@/lib/http/create-json-loader";
import { DEFAULT_PAGE_SIZE, type PaginationMeta } from "@/lib/http/pagination";
import { readApiError } from "@/lib/http/read-api-error";

const fetchGrantsPageOnce = createJsonLoader<AdminGrantsPageResult>("加载授权记录失败");
const fetchGrantsOnce = createJsonLoader<{ grants: AdminGrantListItem[] }>("加载授权记录失败");
const fetchGrantUsersOnce = createJsonLoader<{ users: AdminUserSummary[] }>("加载用户列表失败");
const fetchTenantCatalogOnce = createJsonLoader<AdminTenantCatalogResponse>("加载租户目录失败");

function buildGrantsUrl(userFilter: string, withRevoked: boolean) {
  const params = new URLSearchParams();
  if (userFilter !== "all") params.set("userId", userFilter);
  if (withRevoked) params.set("includeRevoked", "true");
  const query = params.toString();
  return query ? `/api/admin/reply-authority-grants?${query}` : "/api/admin/reply-authority-grants";
}

function buildGrantsPageUrl(params: {
  userFilter: string;
  withRevoked: boolean;
  q: string;
  page: number;
  pageSize: number;
}) {
  const search = new URLSearchParams();
  search.set("page", String(params.page));
  search.set("pageSize", String(params.pageSize));
  if (params.userFilter !== "all") search.set("userId", params.userFilter);
  if (params.withRevoked) search.set("includeRevoked", "true");
  if (params.q.trim()) search.set("q", params.q.trim());
  return `/api/admin/reply-authority-grants?${search.toString()}`;
}

const SCOPE_PRESETS: ReadonlyArray<{
  label: string;
  scopes: readonly ReplyAuthorityAuthScope[];
}> = [
  {
    label: "标准运营全权限",
    scopes: [
      "tenant-config:read",
      "tenant-config:write",
      "brand-config:read",
      "brand-sync:read",
      "brand-sync:write",
      "reply-policy:read",
      "reply-policy:write",
      "reply-policy:validate",
      "reply-policy:preview",
      "reply-policy:judge",
      "reply-feedback:write",
    ],
  },
  {
    label: "只读排查",
    scopes: ["tenant-config:read", "brand-config:read", "brand-sync:read", "reply-policy:read"],
  },
  {
    label: "仅智能回复执行",
    scopes: ["reply-feedback:write"],
  },
];

const SCOPE_GROUPS: ReadonlyArray<{
  label: string;
  scopes: readonly ReplyAuthorityAuthScope[];
}> = [
  {
    label: "租户与品牌数据",
    scopes: [
      "tenant-config:read",
      "tenant-config:write",
      "brand-config:read",
      "brand-sync:read",
      "brand-sync:write",
    ],
  },
  {
    label: "回复策略管理",
    scopes: [
      "reply-policy:read",
      "reply-policy:write",
      "reply-policy:validate",
      "reply-policy:preview",
      "reply-policy:judge",
    ],
  },
  {
    label: "智能回复执行",
    scopes: ["reply-feedback:write"],
  },
];

function groupGrantScopes(scopes: readonly string[]) {
  const assigned = new Set<string>();
  const groups: Array<{ label: string; scopes: string[] }> = [];

  for (const group of SCOPE_GROUPS) {
    const matched = group.scopes.filter((scope) => scopes.includes(scope));
    if (matched.length > 0) {
      groups.push({ label: group.label, scopes: [...matched] });
      for (const scope of matched) assigned.add(scope);
    }
  }

  const remaining = scopes.filter((scope) => !assigned.has(scope));
  if (remaining.length > 0) {
    groups.push({ label: "其他权限", scopes: remaining });
  }

  return groups;
}

export function AdminGrantsManager({ initialUserId }: { initialUserId?: string }) {
  const [grants, setGrants] = useState<AdminGrantListItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    total: 0,
    totalPages: 1,
  });
  const [activeCount, setActiveCount] = useState(0);
  const [selectedUserMerged, setSelectedUserMerged] = useState<EffectiveReplyAuthorityGrant | null>(
    null,
  );
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [catalog, setCatalog] = useState<AdminTenantCatalogResponse | null>(null);
  const [customTenants, setCustomTenants] = useState<string[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedUserFilter, setSelectedUserFilter] = useState(initialUserId ?? "all");
  const [tenantSearch, setTenantSearch] = useState("");
  const [includeRevoked, setIncludeRevoked] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const debouncedSearch = useDebouncedValue(tenantSearch, 250, () => setPage(1));

  const [createOpen, setCreateOpen] = useState(false);
  const [targetUserId, setTargetUserId] = useState(initialUserId ?? "");
  const [selectedTenants, setSelectedTenants] = useState<string[]>([]);
  const [selectedScopes, setSelectedScopes] = useState<ReplyAuthorityAuthScope[]>([
    ...SCOPE_PRESETS[0].scopes,
  ]);
  const [note, setNote] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [targetUserExistingGrant, setTargetUserExistingGrant] =
    useState<EffectiveReplyAuthorityGrant | null>(null);
  const [detailGrantId, setDetailGrantId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<AdminGrantListItem | null>(null);
  const [revoking, setRevoking] = useState(false);

  const mountedRef = useRef(true);
  const grantsReqSeqRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadMetadata = useCallback(async () => {
    try {
      const [usersBody, catalogBody] = await Promise.all([
        fetchGrantUsersOnce("/api/admin/users"),
        fetchTenantCatalogOnce("/api/admin/tenants/catalog"),
      ]);
      if (!mountedRef.current) return;
      setUsers(usersBody.users);
      setCatalog(catalogBody);
    } catch (loadError) {
      if (!mountedRef.current) return;
      setError(loadError instanceof Error ? loadError.message : "加载用户与租户目录失败");
    }
  }, []);

  const loadSelectedUserMerged = useCallback(async (userFilter: string) => {
    if (userFilter === "all") {
      setSelectedUserMerged(null);
      return;
    }

    try {
      const body = await fetchGrantsOnce(buildGrantsUrl(userFilter, false));
      if (!mountedRef.current) return;
      const active = body.grants
        .filter((grant) => grant.revokedAt === null)
        .map((grant) => ({
          tenantIds: grant.tenantIds,
          scopes: grant.scopes,
          revokedAt: null,
        }));
      setSelectedUserMerged(mergeEffectiveReplyAuthorityGrants(active));
    } catch {
      if (mountedRef.current) setSelectedUserMerged(null);
    }
  }, []);

  const loadGrants = useCallback(
    async (
      params: {
        userFilter: string;
        withRevoked: boolean;
        q: string;
        page: number;
        pageSize: number;
      },
      isRefresh = false,
    ) => {
      const seq = ++grantsReqSeqRef.current;
      if (isRefresh || hasLoadedOnceRef.current) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const grantsBody = await fetchGrantsPageOnce(buildGrantsPageUrl(params));
        if (!mountedRef.current || seq !== grantsReqSeqRef.current) return;
        hasLoadedOnceRef.current = true;
        setGrants(grantsBody.grants);
        setPagination(grantsBody.pagination);
        setActiveCount(grantsBody.summary.activeCount);
        if (grantsBody.pagination.page !== params.page) {
          setPage(grantsBody.pagination.page);
        }
      } catch (loadError) {
        if (!mountedRef.current || seq !== grantsReqSeqRef.current) return;
        setError(loadError instanceof Error ? loadError.message : "加载授权数据失败");
      } finally {
        if (mountedRef.current && seq === grantsReqSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    void loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    void loadSelectedUserMerged(selectedUserFilter);
  }, [selectedUserFilter, loadSelectedUserMerged]);

  useEffect(() => {
    void loadGrants(
      {
        userFilter: selectedUserFilter,
        withRevoked: includeRevoked,
        q: debouncedSearch,
        page,
        pageSize,
      },
      false,
    );
  }, [selectedUserFilter, includeRevoked, debouncedSearch, page, pageSize, loadGrants]);

  useEffect(() => {
    if (!createOpen || !targetUserId) {
      setTargetUserExistingGrant(null);
      return;
    }

    let cancelled = false;
    fetchGrantsOnce(buildGrantsUrl(targetUserId, false))
      .then((body) => {
        if (cancelled) return;
        const active = body.grants
          .filter((grant) => grant.revokedAt === null)
          .map((grant) => ({
            tenantIds: grant.tenantIds,
            scopes: grant.scopes,
            revokedAt: null,
          }));
        setTargetUserExistingGrant(mergeEffectiveReplyAuthorityGrants(active));
      })
      .catch(() => {
        if (!cancelled) setTargetUserExistingGrant(null);
      });

    return () => {
      cancelled = true;
    };
  }, [createOpen, targetUserId]);

  const crossTenantExpansionWarning = useMemo(() => {
    if (!targetUserExistingGrant || targetUserExistingGrant.tenantIds.length === 0) {
      return null;
    }
    if (selectedTenants.length === 0) {
      return null;
    }

    const merged = mergeEffectiveReplyAuthorityGrants([
      {
        tenantIds: targetUserExistingGrant.tenantIds,
        scopes: targetUserExistingGrant.scopes,
        revokedAt: null,
      },
      {
        tenantIds: selectedTenants,
        scopes: selectedScopes,
        revokedAt: null,
      },
    ]);

    const existingTenants = new Set(targetUserExistingGrant.tenantIds);
    const existingScopes = new Set(targetUserExistingGrant.scopes);
    const selectedTenantSet = new Set(selectedTenants);
    const selectedScopeSet = new Set(selectedScopes);

    const existingTenantsGainingNewScopes = targetUserExistingGrant.tenantIds.filter(
      (id) => !selectedTenantSet.has(id),
    );
    const newScopesAdded = merged.scopes.filter((scope) => !existingScopes.has(scope));

    const newTenantsAdded = selectedTenants.filter((id) => !existingTenants.has(id));
    const inheritedScopes = targetUserExistingGrant.scopes.filter(
      (scope) => !selectedScopeSet.has(scope),
    );

    if (
      (existingTenantsGainingNewScopes.length > 0 && newScopesAdded.length > 0) ||
      (newTenantsAdded.length > 0 && inheritedScopes.length > 0)
    ) {
      return {
        mergedTenantCount: merged.tenantIds.length,
        mergedScopeCount: merged.scopes.length,
        existingTenantsGainingNewScopes,
        newScopesAdded,
        newTenantsAdded,
        inheritedScopes,
      };
    }

    return null;
  }, [targetUserExistingGrant, selectedTenants, selectedScopes]);

  const userFilterOptions = useMemo(() => {
    return [
      { value: "all", label: "全部用户" },
      ...users.map((user) => ({
        value: user.id,
        label: `${user.displayName} (${user.maskedPhone ?? user.maskedEmail ?? user.id.slice(0, 8)})`,
      })),
    ];
  }, [users]);

  const activeUserOptions = useMemo(() => {
    return users
      .filter((user) => user.status === "active")
      .map((user) => ({
        value: user.id,
        label: `${user.displayName} (${user.maskedPhone ?? user.maskedEmail ?? user.id.slice(0, 8)})`,
      }));
  }, [users]);

  const tenantCatalogItems = useMemo(() => {
    const map = new Map<string, AdminTenantCatalogItem>();
    for (const item of catalog?.tenants ?? []) {
      map.set(item.tenantId, item);
    }
    for (const customId of customTenants) {
      if (!map.has(customId)) {
        map.set(customId, {
          tenantId: customId,
          displayName: null,
          status: null,
          ready: null,
        });
      }
    }
    return [...map.values()].sort((a, b) => a.tenantId.localeCompare(b.tenantId));
  }, [catalog, customTenants]);

  const tenantDisplayMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of tenantCatalogItems) {
      map.set(
        item.tenantId,
        item.displayName ? `${item.displayName} (${item.tenantId})` : item.tenantId,
      );
    }
    return map;
  }, [tenantCatalogItems]);

  const detailGrant = useMemo(
    () => (detailGrantId ? (grants.find((grant) => grant.id === detailGrantId) ?? null) : null),
    [grants, detailGrantId],
  );
  const detailScopeGroups = useMemo(
    () => (detailGrant ? groupGrantScopes(detailGrant.scopes) : []),
    [detailGrant],
  );
  const hasActiveFilters =
    selectedUserFilter !== "all" || tenantSearch.trim().length > 0 || includeRevoked;

  function openCreateDialog() {
    const canPreselect =
      selectedUserFilter !== "all" &&
      activeUserOptions.some((option) => option.value === selectedUserFilter);
    setTargetUserId(canPreselect ? selectedUserFilter : "");
    setSelectedTenants([]);
    setSelectedScopes([...SCOPE_PRESETS[0].scopes]);
    setNote("");
    setCreateError(null);
    setCreateOpen(true);
  }

  function toggleScope(scope: ReplyAuthorityAuthScope, checked: boolean) {
    setSelectedScopes((current) => {
      if (checked) {
        return current.includes(scope) ? current : [...current, scope];
      }
      return current.filter((item) => item !== scope);
    });
  }

  async function submitCreate(event: FormEvent) {
    event.preventDefault();
    if (creating) return;

    if (!targetUserId) {
      setCreateError("请选择要授权的目标用户");
      return;
    }
    if (selectedTenants.length === 0) {
      setCreateError("请至少选择或输入一个租户 ID");
      return;
    }

    setCreating(true);
    setCreateError(null);

    try {
      const response = await fetch("/api/admin/reply-authority-grants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: targetUserId,
          tenantIds: selectedTenants,
          scopes: selectedScopes,
          note: note.trim() || undefined,
        }),
      });

      if (!response.ok) {
        setCreateError(await readApiError(response));
        setCreating(false);
        return;
      }

      setCreateOpen(false);
      setCreating(false);
      consoleToast.success("租户授权已生效");
      await Promise.all([
        loadSelectedUserMerged(selectedUserFilter),
        loadGrants(
          {
            userFilter: selectedUserFilter,
            withRevoked: includeRevoked,
            q: debouncedSearch,
            page,
            pageSize,
          },
          true,
        ),
      ]);
    } catch {
      setCreateError("创建授权失败，请稍后重试");
      setCreating(false);
    }
  }

  async function confirmRevoke() {
    if (!revokeTarget || revoking) return;
    setRevoking(true);

    try {
      const response = await fetch(
        `/api/admin/reply-authority-grants/${encodeURIComponent(revokeTarget.id)}`,
        {
          method: "DELETE",
        },
      );
      if (!response.ok) {
        throw new Error(await readApiError(response));
      }
      const revokedId = revokeTarget.id;
      setRevokeTarget(null);
      if (detailGrantId === revokedId && !includeRevoked) {
        setDetailGrantId(null);
      }
      consoleToast.success("授权记录已吊销");
      await Promise.all([
        loadSelectedUserMerged(selectedUserFilter),
        loadGrants(
          {
            userFilter: selectedUserFilter,
            withRevoked: includeRevoked,
            q: debouncedSearch,
            page,
            pageSize,
          },
          true,
        ),
      ]);
    } catch (revokeError) {
      consoleToast.error(revokeError instanceof Error ? revokeError.message : "吊销授权失败");
    } finally {
      setRevoking(false);
    }
  }

  return (
    <section className="console-page" aria-labelledby="admin-grants-title">
      <header className="console-page-header">
        <div className="console-page-header-copy">
          <h1 id="admin-grants-title">租户访问授权</h1>
          <p>
            管理 Roll 账号可访问的招聘租户与操作权限。CLI、桌面端与后台均实时按此授权签发短期凭证。
          </p>
        </div>
        <div className="console-metrics">
          <div className="console-metric-card">
            <strong>{activeCount}</strong>
            <span>生效授权</span>
          </div>
          <div className="console-metric-card">
            <strong>{tenantCatalogItems.length}</strong>
            <span>目录租户</span>
          </div>
        </div>
      </header>

      <div className="console-toolbar">
        <div className="console-toolbar-filters">
          <div style={{ width: 240, flexShrink: 0 }}>
            <ConsoleSelect
              ariaLabel="按用户筛选"
              onValueChange={(next) => {
                setSelectedUserFilter(next);
                setPage(1);
              }}
              options={userFilterOptions}
              value={selectedUserFilter}
            />
          </div>
          <div className="console-search-box">
            <Search className="console-search-icon" size={15} />
            <ConsoleInput
              aria-label="按租户或备注搜索"
              onValueChange={setTenantSearch}
              placeholder="搜索租户 ID、Scope、用户名或备注..."
              value={tenantSearch}
            />
          </div>
          <ConsoleSwitch
            checked={includeRevoked}
            label="显示已吊销"
            onCheckedChange={(next) => {
              setIncludeRevoked(next);
              setPage(1);
            }}
          />
        </div>
        <div className="console-row-actions">
          <ConsoleButton
            disabled={refreshing || loading}
            onClick={() => {
              void loadMetadata();
              void loadSelectedUserMerged(selectedUserFilter);
              void loadGrants(
                {
                  userFilter: selectedUserFilter,
                  withRevoked: includeRevoked,
                  q: debouncedSearch,
                  page,
                  pageSize,
                },
                true,
              );
            }}
            size="sm"
            variant="ghost"
          >
            <RefreshCw className={refreshing ? "spin" : undefined} size={14} />
            刷新
          </ConsoleButton>
          <ConsoleButton onClick={openCreateDialog} size="sm" variant="primary">
            <Plus size={14} />
            新建授权
          </ConsoleButton>
        </div>
      </div>

      {catalog?.warning ? <ConsoleAlert tone="info">{catalog.warning}</ConsoleAlert> : null}
      {error ? <ConsoleAlert tone="error">{error}</ConsoleAlert> : null}

      {selectedUserMerged ? (
        <section className="console-detail-section">
          <h3>当前筛选用户的合并最终生效权限</h3>
          {selectedUserMerged.tenantIds.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: "var(--fg-muted)" }}>
              该用户当前没有生效中的租户授权。
            </p>
          ) : (
            <div className="console-form-stack" style={{ gap: 10 }}>
              <div className="console-scope-chips">
                {selectedUserMerged.tenantIds.map((tenantId) => (
                  <span className="console-code-chip" key={tenantId}>
                    {tenantDisplayMap.get(tenantId) ?? tenantId}
                  </span>
                ))}
              </div>
              <div className="console-scope-chips">
                {selectedUserMerged.scopes.map((scope) => (
                  <ConsoleBadge key={scope} title={scope} tone="info">
                    {formatScopeLabel(scope)}
                  </ConsoleBadge>
                ))}
              </div>
            </div>
          )}
        </section>
      ) : null}

      {loading ? (
        <div className="console-empty-card">
          <Loader2 className="spin" size={20} />
          <p>正在加载授权记录...</p>
        </div>
      ) : grants.length === 0 ? (
        <ConsoleEmptyState
          action={
            <div className="console-row-actions">
              {hasActiveFilters ? (
                <ConsoleButton
                  onClick={() => {
                    setSelectedUserFilter("all");
                    setTenantSearch("");
                    setIncludeRevoked(false);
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
                新增租户授权
              </ConsoleButton>
            </div>
          }
          description="当前筛选条件下没有租户授权记录。"
          icon={<ShieldCheck size={22} />}
          title="暂无授权记录"
        />
      ) : (
        <>
          <div className="console-table-wrap">
            <table className="console-table">
              <thead>
                <tr>
                  <th>目标用户</th>
                  <th>授权租户</th>
                  <th>权限 Scopes</th>
                  <th>状态</th>
                  <th>备注 / 授予人</th>
                  <th>创建时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {grants.map((grant) => (
                  <tr key={grant.id}>
                    <td>
                      <div className="console-cell-stack">
                        <strong>{grant.userDisplayName}</strong>
                        <small>{grant.userIdentifier}</small>
                      </div>
                    </td>
                    <td>
                      <div className="console-scope-chips">
                        {grant.tenantIds.map((tenantId) => (
                          <span className="console-code-chip" key={tenantId}>
                            {tenantId}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>
                      <div className="console-scope-chips">
                        {grant.scopes.length === 0 ? (
                          <ConsoleBadge tone="neutral">仅基础生成</ConsoleBadge>
                        ) : (
                          <>
                            {grant.scopes.slice(0, 4).map((scope) => (
                              <ConsoleBadge key={scope} title={scope} tone="info">
                                {formatScopeLabel(scope)}
                              </ConsoleBadge>
                            ))}
                            {grant.scopes.length > 4 ? (
                              <button
                                aria-label={`查看全部 ${grant.scopes.length} 项权限`}
                                className="console-scope-more-btn"
                                onClick={() => setDetailGrantId(grant.id)}
                                title={`点击查看全部 ${grant.scopes.length} 项权限明细`}
                                type="button"
                              >
                                +{grant.scopes.length - 4}
                              </button>
                            ) : null}
                          </>
                        )}
                      </div>
                    </td>
                    <td>
                      <ConsoleBadge tone={grant.revokedAt ? "danger" : "success"}>
                        {grant.revokedAt ? "已吊销" : "生效中"}
                      </ConsoleBadge>
                    </td>
                    <td>
                      <div className="console-cell-stack">
                        <span>{grant.note || "—"}</span>
                        {grant.grantedByDisplayName ? (
                          <small>由 {grant.grantedByDisplayName} 授予</small>
                        ) : null}
                      </div>
                    </td>
                    <td className="console-nowrap">{formatDateTime(grant.createdAt)}</td>
                    <td className="console-nowrap">
                      <div className="console-row-actions">
                        <ConsoleButton
                          onClick={() => setDetailGrantId(grant.id)}
                          size="sm"
                          variant="ghost"
                        >
                          <Eye size={14} />
                          详情
                        </ConsoleButton>
                        <ConsoleButton
                          disabled={Boolean(grant.revokedAt)}
                          onClick={() => setRevokeTarget(grant)}
                          size="sm"
                          variant="danger"
                        >
                          <Trash2 size={14} />
                          吊销
                        </ConsoleButton>
                      </div>
                    </td>
                  </tr>
                ))}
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

      {/* Create Grant Dialog */}
      <ConsoleDialog
        description="授权立即生效，多条生效记录会自动按并集为该用户合并。"
        dismissible={!creating}
        footer={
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
              form="create-grant-form"
              type="submit"
              variant="primary"
            >
              {creating ? <Loader2 className="spin" size={14} /> : <Plus size={14} />}
              确认授权
            </ConsoleButton>
          </>
        }
        onOpenChange={(open) => {
          if (!open && !creating) setCreateOpen(false);
        }}
        open={createOpen}
        size="lg"
        title="新增 Reply Authority 租户授权"
      >
        <form className="console-form-stack" id="create-grant-form" onSubmit={submitCreate}>
          <ConsoleField label="目标用户">
            <ConsoleSelect
              ariaLabel="选择目标用户"
              disabled={creating}
              onValueChange={setTargetUserId}
              options={activeUserOptions}
              placeholder="请选择活跃用户"
              value={targetUserId}
            />
          </ConsoleField>

          <div className="console-field">
            <Combobox
              disabled={creating}
              multiple
              onValueChange={setSelectedTenants}
              value={selectedTenants}
            >
              <ComboboxLabel className="console-field-label">
                授权租户（可搜索多选，或输入新 tenantId 后回车添加）
              </ComboboxLabel>
              <ComboboxChips className="console-combobox-chips">
                <ComboboxValue>
                  {(state) =>
                    (state.value as string[]).map((tenantId) => (
                      <ComboboxChip
                        className="console-combobox-chip"
                        key={tenantId}
                        value={tenantId}
                      >
                        <span>{tenantDisplayMap.get(tenantId) ?? tenantId}</span>
                        <ComboboxChipRemove
                          aria-label={`移除 ${tenantId}`}
                          className="console-combobox-chip-remove"
                        >
                          <X size={12} />
                        </ComboboxChipRemove>
                      </ComboboxChip>
                    ))
                  }
                </ComboboxValue>
                <ComboboxInput
                  className="console-combobox-input"
                  placeholder="输入租户名称或 ID 搜索..."
                />
              </ComboboxChips>
              <ComboboxContent className="console-combobox-content" sideOffset={6}>
                <ComboboxList>
                  {tenantCatalogItems.map((item) => (
                    <ComboboxItem
                      className="console-combobox-item"
                      key={item.tenantId}
                      label={
                        item.displayName ? `${item.displayName} ${item.tenantId}` : item.tenantId
                      }
                      value={item.tenantId}
                    >
                      <div className="console-cell-stack">
                        <strong>{item.displayName || item.tenantId}</strong>
                        {item.displayName ? <small>{item.tenantId}</small> : null}
                      </div>
                      <ComboboxItemIndicator>
                        <Check size={14} />
                      </ComboboxItemIndicator>
                    </ComboboxItem>
                  ))}
                  <ComboboxCreate
                    className="console-combobox-create"
                    minLength={1}
                    onCreate={(rawQuery) => {
                      const trimmed = rawQuery.trim();
                      if (!TENANT_ID_PATTERN.test(trimmed)) {
                        consoleToast.error(
                          "tenantId 只能包含字母、数字、下划线或连字符，且长度不超过 64",
                        );
                        return;
                      }
                      setCustomTenants((list) =>
                        list.includes(trimmed) ? list : [...list, trimmed],
                      );
                      setSelectedTenants((list) =>
                        list.includes(trimmed) ? list : [...list, trimmed],
                      );
                    }}
                  >
                    {(state) => (
                      <span>
                        <Plus size={13} style={{ verticalAlign: "-2px", marginRight: 6 }} />
                        添加自定义租户 ID：{state.query}
                      </span>
                    )}
                  </ComboboxCreate>
                </ComboboxList>
                <ComboboxEmpty className="console-combobox-empty">
                  未匹配到目录租户，可继续输入完整 tenantId 添加
                </ComboboxEmpty>
              </ComboboxContent>
            </Combobox>
          </div>

          {crossTenantExpansionWarning ? (
            <ConsoleAlert tone="warning">
              <strong>跨租户并集权限提示：</strong>
              权限 Scope 在用户级跨全部有效租户按并集合并。保存后该用户将对共{" "}
              <strong>{crossTenantExpansionWarning.mergedTenantCount}</strong> 个租户同时拥有{" "}
              <strong>{crossTenantExpansionWarning.mergedScopeCount}</strong> 项合并权限
              {crossTenantExpansionWarning.existingTenantsGainingNewScopes.length > 0 &&
              crossTenantExpansionWarning.newScopesAdded.length > 0
                ? `（原有租户 ${crossTenantExpansionWarning.existingTenantsGainingNewScopes.join("、")} 将新增 ${crossTenantExpansionWarning.newScopesAdded.join("、")}）`
                : ""}
              {crossTenantExpansionWarning.newTenantsAdded.length > 0 &&
              crossTenantExpansionWarning.inheritedScopes.length > 0
                ? `（新选租户 ${crossTenantExpansionWarning.newTenantsAdded.join("、")} 将继承原有 ${crossTenantExpansionWarning.inheritedScopes.join("、")}）`
                : ""}
              。
            </ConsoleAlert>
          ) : null}

          <div className="console-field">
            <span className="console-field-label">权限 Scopes（可套用模板后微调）</span>
            <div className="console-preset-row">
              {SCOPE_PRESETS.map((preset) => (
                <ConsoleButton
                  disabled={creating}
                  key={preset.label}
                  onClick={() => setSelectedScopes([...preset.scopes])}
                  size="sm"
                  variant="secondary"
                >
                  {preset.label}
                </ConsoleButton>
              ))}
              <ConsoleButton
                disabled={creating}
                onClick={() => setSelectedScopes([])}
                size="sm"
                variant="ghost"
              >
                清空
              </ConsoleButton>
            </div>
            <div className="console-scope-grid">
              {REPLY_AUTHORITY_AUTH_SCOPES.map((scope) => (
                <ConsoleCheckbox
                  checked={selectedScopes.includes(scope)}
                  disabled={creating}
                  key={scope}
                  label={
                    <span>
                      <strong>{REPLY_AUTHORITY_SCOPE_LABELS[scope]}</strong>{" "}
                      <small className="console-mono" style={{ color: "var(--fg-dim)" }}>
                        {scope}
                      </small>
                    </span>
                  }
                  onCheckedChange={(checked) => toggleScope(scope, checked)}
                />
              ))}
            </div>
          </div>

          <ConsoleField label="备注（可选）">
            <ConsoleInput
              disabled={creating}
              onValueChange={setNote}
              placeholder="例如：成都运营负责租户授权"
              value={note}
            />
          </ConsoleField>

          {createError ? <ConsoleAlert tone="error">{createError}</ConsoleAlert> : null}
        </form>
      </ConsoleDialog>

      {/* Grant Detail Drawer */}
      <ConsoleDrawer
        description={
          detailGrant
            ? `${detailGrant.userIdentifier} · ${formatRoleLabel(detailGrant.userRole)}`
            : undefined
        }
        headerExtra={<p className="console-page-eyebrow">授权详情</p>}
        onOpenChange={(open) => {
          if (!open) setDetailGrantId(null);
        }}
        open={detailGrant !== null}
        side="right"
        title={detailGrant ? detailGrant.userDisplayName : "授权详情"}
      >
        {detailGrant ? (
          <div className="console-form-stack">
            <section className="console-detail-section">
              <h3>基本信息</h3>
              <dl className="console-kv-list">
                <div>
                  <dt>授权状态</dt>
                  <dd>
                    <ConsoleBadge tone={detailGrant.revokedAt ? "danger" : "success"}>
                      {detailGrant.revokedAt ? "已吊销" : "生效中"}
                    </ConsoleBadge>
                  </dd>
                </div>
                <div>
                  <dt>授予人</dt>
                  <dd>{detailGrant.grantedByDisplayName || "系统 / 历史记录"}</dd>
                </div>
                <div>
                  <dt>创建时间</dt>
                  <dd>{formatDateTime(detailGrant.createdAt)}</dd>
                </div>
                {detailGrant.revokedAt ? (
                  <div>
                    <dt>吊销时间</dt>
                    <dd>{formatDateTime(detailGrant.revokedAt)}</dd>
                  </div>
                ) : (
                  <div>
                    <dt>记录 ID</dt>
                    <dd className="console-mono">{detailGrant.id}</dd>
                  </div>
                )}
              </dl>
              <div className="console-grant-detail-note">
                <span>备注</span>
                <p>{detailGrant.note || "无备注"}</p>
              </div>
            </section>

            <section className="console-detail-section">
              <h3>授权租户（{detailGrant.tenantIds.length}）</h3>
              <div className="console-grant-tenant-list">
                {detailGrant.tenantIds.map((tenantId) => {
                  const catalogItem = tenantCatalogItems.find((item) => item.tenantId === tenantId);
                  return (
                    <div className="console-grant-tenant-item" key={tenantId}>
                      <strong>{catalogItem?.displayName || tenantId}</strong>
                      <code className="console-mono">{tenantId}</code>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="console-detail-section">
              <h3>完整权限 Scopes（{detailGrant.scopes.length} 项）</h3>
              {detailGrant.scopes.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: "var(--fg-muted)" }}>
                  仅基础生成权限，未附加租户配置、数据同步或回复策略管理权限。
                </p>
              ) : (
                <div className="console-scope-detail-groups">
                  {detailScopeGroups.map((group) => (
                    <div className="console-scope-detail-group" key={group.label}>
                      <span className="console-scope-detail-group-title">{group.label}</span>
                      <div className="console-scope-detail-list">
                        {group.scopes.map((scope) => (
                          <div className="console-scope-detail-row" key={scope}>
                            <strong>{formatScopeLabel(scope)}</strong>
                            <code className="console-mono">{scope}</code>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {!detailGrant.revokedAt ? (
              <div className="console-grant-detail-footer">
                <span>吊销后，该条授权将立即停止参与短期凭证签发。</span>
                <ConsoleButton
                  onClick={() => setRevokeTarget(detailGrant)}
                  size="sm"
                  variant="danger"
                >
                  <Trash2 size={14} />
                  吊销此授权
                </ConsoleButton>
              </div>
            ) : null}
          </div>
        ) : null}
      </ConsoleDrawer>

      {/* Revoke Grant Confirmation */}
      <ConfirmDialog
        confirmLabel="确认吊销"
        description={
          revokeTarget
            ? `吊销「${revokeTarget.userDisplayName}」的这条授权记录（租户：${revokeTarget.tenantIds.join("、")}）？后续换票与后台访问将不再包含该授权。`
            : undefined
        }
        onConfirm={confirmRevoke}
        onOpenChange={(open) => {
          if (!open && !revoking) setRevokeTarget(null);
        }}
        open={revokeTarget !== null}
        pending={revoking}
        title="吊销租户授权"
        tone="danger"
      />
    </section>
  );
}
