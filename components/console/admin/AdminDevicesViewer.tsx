"use client";

import { Laptop, Loader2, RefreshCw, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ConsoleButton } from "@/components/console/ui/ConsoleButton";
import {
  ConsoleAlert,
  ConsoleBadge,
  ConsoleEmptyState,
  type ConsoleTone,
} from "@/components/console/ui/ConsoleFeedback";
import { ConsoleInput } from "@/components/console/ui/ConsoleFormControls";
import { ConsoleSelect } from "@/components/console/ui/ConsoleSelect";
import type { AdminDeviceRecord } from "@/lib/db/admin-devices";
import { formatDateTime } from "@/lib/format/date-time";
import { createJsonLoader } from "@/lib/http/create-json-loader";

const fetchAdminDevicesOnce = createJsonLoader<{ devices: AdminDeviceRecord[] }>(
  "加载全局设备记录失败",
);

const STATUS_OPTIONS = [
  { value: "all", label: "全部状态" },
  { value: "paired", label: "已配对" },
  { value: "pending", label: "待兑换" },
  { value: "revoked", label: "已解除" },
  { value: "expired", label: "已过期" },
] as const;

function statusBadge(status: string): { label: string; tone: ConsoleTone } {
  if (status === "paired") return { label: "已配对", tone: "success" };
  if (status === "pending") return { label: "待兑换", tone: "warning" };
  if (status === "revoked") return { label: "已解除", tone: "danger" };
  if (status === "expired") return { label: "已过期", tone: "neutral" };
  return { label: status, tone: "neutral" };
}

function formatPlatform(platform: string | null) {
  if (platform === "darwin") return "macOS";
  if (platform === "win32") return "Windows";
  if (platform === "linux") return "Linux";
  return "未上报";
}

export function AdminDevicesViewer() {
  const [devices, setDevices] = useState<AdminDeviceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const mountedRef = useRef(true);
  const reqSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadDevices = useCallback(async (isRefresh = false) => {
    const seq = ++reqSeqRef.current;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const body = await fetchAdminDevicesOnce("/api/admin/devices");
      if (!mountedRef.current || seq !== reqSeqRef.current) return;
      setDevices(body.devices);
    } catch (loadError) {
      if (!mountedRef.current || seq !== reqSeqRef.current) return;
      setError(loadError instanceof Error ? loadError.message : "加载全局设备记录失败");
    } finally {
      if (mountedRef.current && seq === reqSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadDevices(false);
  }, [loadDevices]);

  const filteredDevices = useMemo(() => {
    const q = query.trim().toLowerCase();
    return devices.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (!q) return true;
      return [
        item.deviceName,
        item.workspaceId,
        item.workspacePath ?? "",
        item.platform ?? "",
        item.userDisplayName,
        item.userIdentifier,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [devices, query, statusFilter]);

  const pairedCount = useMemo(
    () => devices.filter((item) => item.status === "paired").length,
    [devices],
  );
  const hasActiveFilters = query.trim().length > 0 || statusFilter !== "all";

  return (
    <section className="console-page" aria-labelledby="admin-devices-title">
      <header className="console-page-header">
        <div className="console-page-header-copy">
          <h1 id="admin-devices-title">全局设备排查</h1>
          <p>只读查看全平台已登记的本机工作区绑定记录，用于定位连接与凭证问题。</p>
        </div>
        <div className="console-metrics">
          <div className="console-metric-card">
            <strong>{pairedCount}</strong>
            <span>已配对</span>
          </div>
          <div className="console-metric-card">
            <strong>{devices.length}</strong>
            <span>总记录</span>
          </div>
        </div>
      </header>

      <div className="console-toolbar">
        <div className="console-toolbar-filters">
          <div className="console-search-box">
            <Search className="console-search-icon" size={15} />
            <ConsoleInput
              aria-label="搜索全局设备"
              onValueChange={setQuery}
              placeholder="按用户、设备名、Workspace ID 或目录搜索..."
              value={query}
            />
          </div>
          <div className="console-filter-select">
            <ConsoleSelect
              ariaLabel="按状态筛选"
              onValueChange={setStatusFilter}
              options={STATUS_OPTIONS}
              value={statusFilter}
            />
          </div>
        </div>
        <ConsoleButton
          disabled={refreshing || loading}
          onClick={() => void loadDevices(true)}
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
          <p>正在加载全局设备记录...</p>
        </div>
      ) : filteredDevices.length === 0 ? (
        <ConsoleEmptyState
          action={
            hasActiveFilters ? (
              <ConsoleButton
                onClick={() => {
                  setQuery("");
                  setStatusFilter("all");
                }}
                size="sm"
                variant="secondary"
              >
                重置筛选
              </ConsoleButton>
            ) : undefined
          }
          description="没有匹配当前条件的本机设备绑定记录。"
          icon={<Laptop size={22} />}
          title="暂无设备记录"
        />
      ) : (
        <div className="console-table-wrap">
          <table className="console-table">
            <thead>
              <tr>
                <th>所属用户</th>
                <th>设备与工作区</th>
                <th>状态</th>
                <th>平台</th>
                <th>Workspace ID</th>
                <th>绑定 / 最近同步</th>
              </tr>
            </thead>
            <tbody>
              {filteredDevices.map((item) => {
                const badge = statusBadge(item.status);
                return (
                  <tr key={item.id}>
                    <td>
                      <div className="console-cell-stack">
                        <strong>{item.userDisplayName}</strong>
                        <small>{item.userIdentifier}</small>
                      </div>
                    </td>
                    <td>
                      <div className="console-cell-stack">
                        <strong>{item.deviceName || "未命名设备"}</strong>
                        {item.workspacePath ? <small>{item.workspacePath}</small> : null}
                      </div>
                    </td>
                    <td className="console-nowrap">
                      <ConsoleBadge tone={badge.tone}>{badge.label}</ConsoleBadge>
                    </td>
                    <td className="console-nowrap">{formatPlatform(item.platform)}</td>
                    <td className="console-nowrap">
                      <span className="console-code-chip" title={item.workspaceId}>
                        {item.workspaceId.slice(0, 8)}...{item.workspaceId.slice(-4)}
                      </span>
                    </td>
                    <td className="console-nowrap">
                      <div className="console-cell-stack">
                        <span>{formatDateTime(item.enrolledAt ?? item.createdAt)}</span>
                        {item.lastSyncedAt ? (
                          <small>同步 {formatDateTime(item.lastSyncedAt)}</small>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
