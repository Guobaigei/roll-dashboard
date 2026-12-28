"use client";

import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  KeyRound,
  Laptop,
  Loader2,
  Pencil,
  RefreshCw,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { ConfirmDialog } from "@/components/console/ui/ConsoleAlertDialog";
import { ConsoleButton } from "@/components/console/ui/ConsoleButton";
import { ConsoleDialog } from "@/components/console/ui/ConsoleDialog";
import {
  ConsoleAlert,
  ConsoleBadge,
  ConsoleEmptyState,
} from "@/components/console/ui/ConsoleFeedback";
import { ConsoleField, ConsoleInput } from "@/components/console/ui/ConsoleFormControls";
import { consoleToast } from "@/components/console/ui/ConsoleToast";
import { formatDateTime } from "@/lib/format/date-time";
import { createJsonLoader } from "@/lib/http/create-json-loader";
import { readApiError } from "@/lib/http/read-api-error";

type WorkspaceStatus = "pending" | "paired" | "expired" | "revoked";

type CompanionWorkspaceItem = {
  id: string;
  workspaceId: string;
  deviceId: string | null;
  deviceName: string;
  workspacePath: string | null;
  platform: string | null;
  status: WorkspaceStatus;
  online: boolean;
  codeExpiresAt: string | null;
  enrolledAt: string | null;
  revokedAt: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type WorkspacesPayload = {
  workspaces: CompanionWorkspaceItem[];
  relayHost: string;
  relayStatusUnavailable: boolean;
};

type IssuedEnrollment = {
  code: string;
  workspaceId: string;
  expiresAt: string;
  relayHost: string;
  workspace: CompanionWorkspaceItem;
};

const CLI_QUICK_COMMAND = "roll login && roll companion enroll --workspace /path/to/your/workspace";
const fetchWorkspacesOnce = createJsonLoader<WorkspacesPayload>("读取设备列表失败");

function formatPlatformLabel(platform: string | null): string {
  if (platform === "darwin") return "macOS";
  if (platform === "win32") return "Windows";
  if (platform === "linux") return "Linux";
  return "未上报";
}

function shortUuid(id: string): string {
  return id.length > 13 ? `${id.slice(0, 8)}...${id.slice(-4)}` : id;
}

function shellSingleQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function ConsoleDeviceManager() {
  const [workspaces, setWorkspaces] = useState<CompanionWorkspaceItem[]>([]);
  const [relayHost, setRelayHost] = useState("sponge-mcp.duliday.com");
  const [relayStatusUnavailable, setRelayStatusUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [newDeviceName, setNewDeviceName] = useState("");
  const [issuing, setIssuing] = useState(false);
  const [issuedEnrollment, setIssuedEnrollment] = useState<IssuedEnrollment | null>(null);

  const [renameTarget, setRenameTarget] = useState<CompanionWorkspaceItem | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  const [pendingRevoke, setPendingRevoke] = useState<CompanionWorkspaceItem | null>(null);
  const [revoking, setRevoking] = useState(false);

  const [showHistory, setShowHistory] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const reqSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadWorkspaces = useCallback(async (mode: "initial" | "refresh" = "initial") => {
    const seq = ++reqSeqRef.current;
    if (mode === "initial") setLoading(true);
    else setRefreshing(true);
    setLoadError(null);

    try {
      const data = await fetchWorkspacesOnce("/api/companion/workspaces");
      if (!mountedRef.current || seq !== reqSeqRef.current) return;
      setWorkspaces(data.workspaces);
      setRelayHost(data.relayHost);
      setRelayStatusUnavailable(data.relayStatusUnavailable);
    } catch (error) {
      if (!mountedRef.current || seq !== reqSeqRef.current) return;
      setLoadError(error instanceof Error ? error.message : "读取设备列表失败，请稍后重试");
    } finally {
      if (mountedRef.current && seq === reqSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadWorkspaces("initial");
  }, [loadWorkspaces]);

  useEffect(() => {
    if (!copiedKey) return;
    const timer = window.setTimeout(() => setCopiedKey(null), 1800);
    return () => window.clearTimeout(timer);
  }, [copiedKey]);

  async function copyText(key: string, value: string, successLabel: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      consoleToast.success(successLabel);
    } catch {
      consoleToast.error("无法访问剪贴板，请手动选中复制");
    }
  }

  async function handleIssueEnrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (issuing || revoking) return;

    setActionError(null);
    setIssuing(true);

    try {
      const response = await fetch("/api/companion/enrollments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceName: newDeviceName.trim() || undefined,
        }),
      });

      if (!response.ok) {
        setActionError(await readApiError(response));
        return;
      }

      const issued = (await response.json()) as IssuedEnrollment;
      setIssuedEnrollment(issued);
      setNewDeviceName("");
      setWorkspaces((current) => [
        issued.workspace,
        ...current.filter((item) => item.workspaceId !== issued.workspaceId),
      ]);
      consoleToast.success("一次性配对码已生成");
    } catch {
      setActionError("生成配对码失败，请稍后重试");
    } finally {
      setIssuing(false);
    }
  }

  function openRenameDialog(item: CompanionWorkspaceItem) {
    setRenameTarget(item);
    setRenameValue(item.deviceName);
    setRenameError(null);
  }

  async function submitRename(event: FormEvent) {
    event.preventDefault();
    if (!renameTarget || renaming) return;

    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenameError("设备名称不能为空");
      return;
    }

    setRenameError(null);
    setRenaming(true);
    try {
      const response = await fetch(
        `/api/companion/workspaces/${encodeURIComponent(renameTarget.workspaceId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deviceName: trimmed }),
        },
      );

      if (!response.ok) {
        setRenameError(await readApiError(response));
        setRenaming(false);
        return;
      }

      const body = (await response.json()) as { workspace: CompanionWorkspaceItem };
      setWorkspaces((current) =>
        current.map((item) =>
          item.workspaceId === renameTarget.workspaceId ? body.workspace : item,
        ),
      );
      setRenameTarget(null);
      setRenaming(false);
      consoleToast.success("设备名称已更新");
    } catch {
      setRenameError("更新设备名称失败，请稍后重试");
      setRenaming(false);
    }
  }

  async function handleConfirmRevoke() {
    if (!pendingRevoke || revoking) return;
    setRevoking(true);
    const workspaceId = pendingRevoke.workspaceId;

    try {
      const response = await fetch(`/api/companion/workspaces/${encodeURIComponent(workspaceId)}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        throw new Error(await readApiError(response));
      }

      const body = (await response.json()) as { workspace: CompanionWorkspaceItem };
      setWorkspaces((current) =>
        current.map((item) => (item.workspaceId === workspaceId ? body.workspace : item)),
      );
      if (issuedEnrollment?.workspaceId === workspaceId) {
        setIssuedEnrollment(null);
      }
      setPendingRevoke(null);
      consoleToast.success("设备已解除绑定并吊销云端凭证");
    } catch (revokeError) {
      consoleToast.error(revokeError instanceof Error ? revokeError.message : "解除绑定失败");
      setPendingRevoke(null);
    } finally {
      setRevoking(false);
    }
  }

  const activeWorkspaces = workspaces.filter(
    (item) => item.status === "paired" || item.status === "pending",
  );
  const historyWorkspaces = workspaces.filter(
    (item) => item.status === "revoked" || item.status === "expired",
  );
  const pairedCount = activeWorkspaces.filter((item) => item.status === "paired").length;
  const onlineCount = activeWorkspaces.filter(
    (item) => item.status === "paired" && item.online,
  ).length;

  return (
    <section className="console-page" aria-labelledby="console-devices-title">
      <header className="console-page-header">
        <div>
          <p className="console-page-eyebrow">COMPANION_RELAY</p>
          <h1 id="console-devices-title">我的设备</h1>
          <p>
            管理绑定到当前 Roll 账号的本机 Companion 设备（Relay：{relayHost}
            ）。支持终端一键绑定、实时在线监测与随时远程吊销。
          </p>
        </div>
        <div className="console-metrics">
          <div className="console-metric-card">
            <strong>
              {onlineCount} / {pairedCount}
            </strong>
            <span>在线 / 已绑定</span>
          </div>
          <ConsoleButton
            disabled={loading || refreshing}
            onClick={() => void loadWorkspaces("refresh")}
            size="sm"
            variant="secondary"
          >
            <RefreshCw className={refreshing ? "spin" : undefined} size={14} />
            刷新状态
          </ConsoleButton>
        </div>
      </header>

      <div className="console-card console-form-stack">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <strong style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 15 }}>
            <Terminal size={17} />
            绑定新设备
          </strong>
        </div>

        <div className="console-copy-box">
          <div className="console-copy-box-head">
            <span>方式一：终端免配对码一键绑定（推荐）</span>
            <ConsoleButton
              onClick={() =>
                void copyText("cli-quick", CLI_QUICK_COMMAND, "已复制终端一键绑定命令")
              }
              size="sm"
              variant="secondary"
            >
              {copiedKey === "cli-quick" ? <Check size={13} /> : <Copy size={13} />}
              {copiedKey === "cli-quick" ? "已复制" : "复制命令"}
            </ConsoleButton>
          </div>
          <pre className="console-copy-code">{CLI_QUICK_COMMAND}</pre>
        </div>

        <form className="console-form-stack" onSubmit={handleIssueEnrollment}>
          <span className="console-field-label">
            方式二：生成一次性配对码（兼容无登录终端 / 脚本绑定）
          </span>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 260px" }}>
              <ConsoleInput
                aria-label="设备备注名"
                disabled={issuing || revoking}
                maxLength={128}
                onValueChange={setNewDeviceName}
                placeholder="可选设备备注名（例如：公司 MacBook Pro）"
                value={newDeviceName}
              />
            </div>
            <ConsoleButton disabled={issuing || revoking} type="submit" variant="primary">
              {issuing ? <Loader2 className="spin" size={15} /> : <KeyRound size={15} />}
              生成一次性配对码
            </ConsoleButton>
          </div>
        </form>

        {issuedEnrollment ? (
          <div className="console-copy-box">
            <div className="console-copy-box-head">
              <span>一次性配对码（过期时间：{formatDateTime(issuedEnrollment.expiresAt)}）</span>
              <div className="console-row-actions">
                <ConsoleButton
                  onClick={() =>
                    void copyText("pairing-code", issuedEnrollment.code, "已复制一次性配对码")
                  }
                  size="sm"
                  variant="secondary"
                >
                  {copiedKey === "pairing-code" ? <Check size={13} /> : <Copy size={13} />}
                  复制配对码
                </ConsoleButton>
                <ConsoleButton
                  onClick={() =>
                    void copyText(
                      "pairing-cmd",
                      `printf '%s' ${shellSingleQuote(issuedEnrollment.code)} | roll companion enroll --code-stdin --workspace /path/to/your/workspace`,
                      "已复制手动绑定命令",
                    )
                  }
                  size="sm"
                  variant="primary"
                >
                  {copiedKey === "pairing-cmd" ? <Check size={13} /> : <Copy size={13} />}
                  复制命令
                </ConsoleButton>
                <ConsoleButton
                  aria-label="清除配对码显示"
                  onClick={() => setIssuedEnrollment(null)}
                  size="icon"
                  variant="ghost"
                >
                  <X size={14} />
                </ConsoleButton>
              </div>
            </div>
            <pre className="console-copy-code">{issuedEnrollment.code}</pre>
          </div>
        ) : null}

        {actionError ? <ConsoleAlert tone="error">{actionError}</ConsoleAlert> : null}
      </div>

      {relayStatusUnavailable ? (
        <ConsoleAlert tone="warning">
          暂时无法连接 Relay 获取实时在线状态，下方展示已记录的绑定信息，请稍后刷新。
        </ConsoleAlert>
      ) : null}

      {loadError ? <ConsoleAlert tone="error">{loadError}</ConsoleAlert> : null}

      {loading ? (
        <div className="console-empty-card">
          <Loader2 className="spin" size={20} />
          <p>正在读取设备列表与实时在线状态...</p>
        </div>
      ) : activeWorkspaces.length === 0 && !loadError ? (
        <ConsoleEmptyState
          description="运行上方终端一键绑定命令或生成一次性配对码，即可将本机工作区接入云端 Companion Relay。"
          icon={<Laptop size={24} />}
          title="尚未绑定任何 Companion 设备"
        />
      ) : (
        <div className="console-table-wrap">
          <table className="console-table">
            <thead>
              <tr>
                <th>设备名称</th>
                <th>在线状态</th>
                <th>Workspace ID</th>
                <th>平台与目录</th>
                <th>绑定 / 过期时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {activeWorkspaces.map((item) => {
                const badgeTone =
                  item.status === "paired" ? (item.online ? "success" : "neutral") : "warning";
                const badgeText =
                  item.status === "paired" ? (item.online ? "在线" : "离线") : "等待终端兑换";

                return (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.deviceName || "未命名设备"}</strong>
                    </td>
                    <td>
                      <ConsoleBadge tone={badgeTone}>{badgeText}</ConsoleBadge>
                    </td>
                    <td>
                      <ConsoleButton
                        onClick={() =>
                          void copyText(
                            `ws:${item.workspaceId}`,
                            item.workspaceId,
                            "已复制 Workspace ID",
                          )
                        }
                        size="sm"
                        title={item.workspaceId}
                        variant="ghost"
                      >
                        <code>{shortUuid(item.workspaceId)}</code>
                        {copiedKey === `ws:${item.workspaceId}` ? (
                          <Check size={12} />
                        ) : (
                          <Copy size={12} />
                        )}
                      </ConsoleButton>
                    </td>
                    <td>
                      <div className="console-cell-stack">
                        <span>{formatPlatformLabel(item.platform)}</span>
                        {item.workspacePath ? <small>{item.workspacePath}</small> : null}
                      </div>
                    </td>
                    <td>
                      {item.status === "paired"
                        ? formatDateTime(item.enrolledAt ?? item.createdAt)
                        : formatDateTime(item.codeExpiresAt)}
                    </td>
                    <td>
                      <div className="console-row-actions">
                        <ConsoleButton
                          disabled={revoking}
                          onClick={() => openRenameDialog(item)}
                          size="sm"
                          variant="secondary"
                        >
                          <Pencil size={13} />
                          重命名
                        </ConsoleButton>
                        <ConsoleButton
                          disabled={revoking}
                          onClick={() => setPendingRevoke(item)}
                          size="sm"
                          variant="danger"
                        >
                          <Trash2 size={13} />
                          解除绑定
                        </ConsoleButton>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {historyWorkspaces.length > 0 ? (
        <div className="console-form-stack">
          <div>
            <ConsoleButton
              onClick={() => setShowHistory((open) => !open)}
              size="sm"
              variant="ghost"
            >
              {showHistory ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              历史记录（已解除 / 已过期：{historyWorkspaces.length}）
            </ConsoleButton>
          </div>
          {showHistory ? (
            <div className="console-table-wrap">
              <table className="console-table">
                <thead>
                  <tr>
                    <th>设备名称</th>
                    <th>状态</th>
                    <th>Workspace ID</th>
                    <th>平台与目录</th>
                    <th>时间</th>
                  </tr>
                </thead>
                <tbody>
                  {historyWorkspaces.map((item) => (
                    <tr key={item.id}>
                      <td>{item.deviceName || "未命名设备"}</td>
                      <td>
                        <ConsoleBadge tone="neutral">
                          {item.status === "revoked" ? "已解除" : "已过期"}
                        </ConsoleBadge>
                      </td>
                      <td>
                        <span className="console-code-chip">{shortUuid(item.workspaceId)}</span>
                      </td>
                      <td>
                        <div className="console-cell-stack">
                          <span>{formatPlatformLabel(item.platform)}</span>
                          {item.workspacePath ? <small>{item.workspacePath}</small> : null}
                        </div>
                      </td>
                      <td>
                        {item.status === "revoked"
                          ? formatDateTime(item.revokedAt ?? item.updatedAt)
                          : formatDateTime(item.codeExpiresAt ?? item.updatedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}

      <ConsoleDialog
        description={renameTarget ? `Workspace ID：${renameTarget.workspaceId}` : undefined}
        dismissible={!renaming}
        footer={
          <>
            <ConsoleButton
              disabled={renaming}
              onClick={() => setRenameTarget(null)}
              variant="secondary"
            >
              取消
            </ConsoleButton>
            <ConsoleButton
              disabled={renaming}
              form="rename-device-form"
              type="submit"
              variant="primary"
            >
              {renaming ? <Loader2 className="spin" size={14} /> : null}
              保存名称
            </ConsoleButton>
          </>
        }
        onOpenChange={(open) => {
          if (!open && !renaming) setRenameTarget(null);
        }}
        open={renameTarget !== null}
        title="重命名设备"
      >
        <form className="console-form-stack" id="rename-device-form" onSubmit={submitRename}>
          <ConsoleField label="设备名称">
            <ConsoleInput
              disabled={renaming}
              maxLength={128}
              onValueChange={setRenameValue}
              placeholder="输入设备名称"
              required
              value={renameValue}
            />
          </ConsoleField>
          {renameError ? <ConsoleAlert tone="error">{renameError}</ConsoleAlert> : null}
        </form>
      </ConsoleDialog>

      <ConfirmDialog
        confirmLabel="确认解除绑定"
        description={
          pendingRevoke
            ? `将解除「${pendingRevoke.deviceName || "未命名设备"}」（${pendingRevoke.workspaceId}）的 Companion 绑定，云端 Relay 会立即撤销该设备凭证并断开连接。`
            : undefined
        }
        onConfirm={handleConfirmRevoke}
        onOpenChange={(open) => {
          if (!open && !revoking) setPendingRevoke(null);
        }}
        open={pendingRevoke !== null}
        pending={revoking}
        title="解除设备绑定"
        tone="danger"
      />
    </section>
  );
}
