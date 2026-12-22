"use client";

import {
  AlertTriangle,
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
import { type FormEvent, useCallback, useEffect, useState } from "react";

import { RequestOverlay } from "@/components/ui/RequestOverlay";
import { StatusToast } from "@/components/ui/StatusToast";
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

function formatPlatformLabel(platform: string | null): string {
  if (platform === "darwin") {
    return "macOS";
  }
  if (platform === "win32") {
    return "Windows";
  }
  if (platform === "linux") {
    return "Linux";
  }
  return "未上报";
}

function formatDateTime(iso: string | null): string {
  if (!iso) {
    return "—";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return date.toLocaleString("zh-CN", {
    hour12: false,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function shortUuid(id: string): string {
  return id.length > 13 ? `${id.slice(0, 8)}...${id.slice(-4)}` : id;
}

function shellSingleQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function DeviceManager() {
  const [workspaces, setWorkspaces] = useState<CompanionWorkspaceItem[]>([]);
  const [relayHost, setRelayHost] = useState("sponge-mcp.duliday.com");
  const [relayStatusUnavailable, setRelayStatusUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [newDeviceName, setNewDeviceName] = useState("");
  const [issuing, setIssuing] = useState(false);
  const [issuedEnrollment, setIssuedEnrollment] = useState<IssuedEnrollment | null>(null);

  const [editingWorkspaceId, setEditingWorkspaceId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [savingNameId, setSavingNameId] = useState<string | null>(null);

  const [pendingRevoke, setPendingRevoke] = useState<CompanionWorkspaceItem | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const [showHistory, setShowHistory] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadWorkspaces = useCallback(async (mode: "initial" | "refresh" = "initial") => {
    if (mode === "initial") {
      setLoading(true);
    } else {
      setRefreshing(true);
    }
    setLoadError(null);

    try {
      const response = await fetch("/api/companion/workspaces", { cache: "no-store" });
      if (!response.ok) {
        setLoadError(await readApiError(response));
        return;
      }

      const data = (await response.json()) as WorkspacesPayload;
      setWorkspaces(data.workspaces);
      setRelayHost(data.relayHost);
      setRelayStatusUnavailable(data.relayStatusUnavailable);
    } catch {
      setLoadError("读取设备列表失败，请稍后重试");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspaces("initial");
  }, [loadWorkspaces]);

  useEffect(() => {
    if (!notice) {
      return;
    }
    const timer = window.setTimeout(() => setNotice(null), 2600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!copiedKey) {
      return;
    }
    const timer = window.setTimeout(() => setCopiedKey(null), 1800);
    return () => window.clearTimeout(timer);
  }, [copiedKey]);

  async function copyText(key: string, value: string, successLabel: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setNotice(successLabel);
    } catch {
      setActionError("无法访问剪贴板，请手动选中复制");
    }
  }

  async function handleIssueEnrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (issuing || revokingId) {
      return;
    }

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
      setNotice("一次性配对码已生成，请及时在终端完成绑定");
    } catch {
      setActionError("生成配对码失败，请稍后重试");
    } finally {
      setIssuing(false);
    }
  }

  function startEditName(item: CompanionWorkspaceItem) {
    setActionError(null);
    setEditingWorkspaceId(item.workspaceId);
    setEditingName(item.deviceName);
  }

  async function handleSaveName(workspaceId: string) {
    const trimmed = editingName.trim();
    if (!trimmed) {
      setActionError("设备名称不能为空");
      return;
    }

    setActionError(null);
    setSavingNameId(workspaceId);
    try {
      const response = await fetch(`/api/companion/workspaces/${encodeURIComponent(workspaceId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceName: trimmed }),
      });

      if (!response.ok) {
        setActionError(await readApiError(response));
        return;
      }

      const body = (await response.json()) as { workspace: CompanionWorkspaceItem };
      setWorkspaces((current) =>
        current.map((item) => (item.workspaceId === workspaceId ? body.workspace : item)),
      );
      setEditingWorkspaceId(null);
      setNotice("设备名称已更新");
    } catch {
      setActionError("更新设备名称失败，请稍后重试");
    } finally {
      setSavingNameId(null);
    }
  }

  async function handleConfirmRevoke(workspaceId: string) {
    setActionError(null);
    setRevokingId(workspaceId);
    try {
      const response = await fetch(`/api/companion/workspaces/${encodeURIComponent(workspaceId)}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        setActionError(await readApiError(response));
        setPendingRevoke(null);
        return;
      }

      const body = (await response.json()) as { workspace: CompanionWorkspaceItem };
      setWorkspaces((current) =>
        current.map((item) => (item.workspaceId === workspaceId ? body.workspace : item)),
      );
      if (issuedEnrollment?.workspaceId === workspaceId) {
        setIssuedEnrollment(null);
      }
      setPendingRevoke(null);
      setNotice("设备已解除绑定并吊销云端凭证");
    } catch {
      setActionError("解除绑定失败，请稍后重试");
      setPendingRevoke(null);
    } finally {
      setRevokingId(null);
    }
  }

  const activeWorkspaces = workspaces.filter(
    (item) => item.status === "paired" || item.status === "pending",
  );
  const historyWorkspaces = workspaces.filter(
    (item) => item.status === "revoked" || item.status === "expired",
  );
  const onlineCount = activeWorkspaces.filter(
    (item) => item.status === "paired" && item.online,
  ).length;

  return (
    <>
      <RequestOverlay
        active={issuing || Boolean(revokingId) || Boolean(savingNameId)}
        label={
          issuing
            ? "正在向 Relay 申请一次性配对码"
            : revokingId
              ? "正在吊销设备绑定并断开连接"
              : "正在保存设备名称"
        }
      />

      {pendingRevoke ? (
        <div className="operator-confirm-backdrop" role="presentation">
          <div
            aria-labelledby="revoke-device-title"
            aria-modal="true"
            className="operator-confirm-dialog"
            role="dialog"
          >
            <button
              aria-label="取消解除绑定"
              className="operator-confirm-close"
              disabled={Boolean(revokingId)}
              onClick={() => setPendingRevoke(null)}
              type="button"
            >
              <X size={16} />
            </button>
            <div className="operator-confirm-icon">
              <AlertTriangle size={22} />
            </div>
            <div className="operator-confirm-copy">
              <h2 id="revoke-device-title">确认解除此设备的 Companion 绑定？</h2>
              <p>
                解除后，云端 Relay
                会立即撤销该设备凭证并断开在线远程连接。如需重新使用，需要在该设备上重新执行绑定。
              </p>
            </div>
            <div className="operator-confirm-target">
              <strong>{pendingRevoke.deviceName || "未命名设备"}</strong>
              <small>workspace:{pendingRevoke.workspaceId}</small>
            </div>
            <div className="operator-confirm-actions">
              <button
                className="operator-secondary-btn"
                disabled={Boolean(revokingId)}
                onClick={() => setPendingRevoke(null)}
                type="button"
              >
                取消
              </button>
              <button
                className="operator-danger-btn"
                disabled={Boolean(revokingId)}
                onClick={() => handleConfirmRevoke(pendingRevoke.workspaceId)}
                type="button"
              >
                {revokingId === pendingRevoke.workspaceId ? (
                  <Loader2 className="spin" size={16} />
                ) : (
                  <Trash2 size={16} />
                )}
                确认解除绑定
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <section
        aria-busy={loading || refreshing || issuing || Boolean(revokingId)}
        aria-labelledby="devices-title"
        className="operator-shell"
      >
        <div className="operator-hero operator-hero-row">
          <div>
            <p className="eyebrow">COMPANION_RELAY</p>
            <h1 id="devices-title">我的设备</h1>
            <p>
              管理绑定到当前 Roll 账号的本机 Companion 设备（Relay：{relayHost}
              ）。支持终端免配对码一键绑定、实时在线监测与随时远程吊销。
            </p>
          </div>
          <div className="operator-device-hero-actions">
            <div className="operator-metric-card">
              <span>在线设备</span>
              <strong>
                {onlineCount} / {activeWorkspaces.filter((item) => item.status === "paired").length}
              </strong>
            </div>
            <button
              className="operator-secondary-btn"
              disabled={loading || refreshing}
              onClick={() => void loadWorkspaces("refresh")}
              type="button"
            >
              <RefreshCw className={refreshing ? "spin" : undefined} size={15} />
              刷新状态
            </button>
          </div>
        </div>

        <StatusToast active={Boolean(notice)} message={notice ?? ""} />

        <div className="operator-grid">
          <div className="operator-panel operator-device-guide-panel">
            <div className="operator-panel-title">
              <Terminal size={18} />
              绑定新设备
            </div>

            <div className="operator-device-method">
              <div className="operator-device-method-head">
                <strong>方式一：终端免配对码一键绑定（推荐）</strong>
                <button
                  className="operator-icon-btn"
                  onClick={() =>
                    void copyText("cli-quick", CLI_QUICK_COMMAND, "已复制终端一键绑定命令")
                  }
                  type="button"
                >
                  {copiedKey === "cli-quick" ? <Check size={14} /> : <Copy size={14} />}
                  复制命令
                </button>
              </div>
              <p className="operator-device-hint">
                已登录 Roll CLI 后，直接指定本地工作目录即可自动申请并兑换绑定，无需手工复制配对码：
              </p>
              <pre className="operator-device-code">{CLI_QUICK_COMMAND}</pre>
            </div>

            <form
              className="operator-form operator-device-manual-form"
              onSubmit={handleIssueEnrollment}
            >
              <div className="operator-device-method-head">
                <strong>方式二：生成一次性配对码（兼容无登录终端 / 脚本绑定）</strong>
              </div>
              <div className="operator-device-manual-row">
                <input
                  disabled={issuing || Boolean(revokingId)}
                  maxLength={128}
                  onChange={(event) => setNewDeviceName(event.target.value)}
                  placeholder="可选设备备注名（例如：公司 MacBook Pro）"
                  value={newDeviceName}
                />
                <button
                  className="auth-submit-btn"
                  disabled={issuing || Boolean(revokingId)}
                  type="submit"
                >
                  {issuing ? <Loader2 className="spin" size={16} /> : <KeyRound size={16} />}
                  生成一次性配对码
                </button>
              </div>
            </form>

            {issuedEnrollment ? (
              <div className="operator-device-pairing-box">
                <div className="operator-device-pairing-head">
                  <strong>一次性配对码（仅显示本次）</strong>
                  <button
                    aria-label="关闭配对码提示"
                    className="operator-icon-btn"
                    onClick={() => setIssuedEnrollment(null)}
                    type="button"
                  >
                    <X size={14} />
                    关闭并清除显示
                  </button>
                </div>
                <p className="operator-device-hint">
                  过期时间：{formatDateTime(issuedEnrollment.expiresAt)}
                  。配对码仅在本次可见且不会被服务端保存。
                </p>
                <div className="operator-device-pairing-value">
                  <code>{issuedEnrollment.code}</code>
                  <button
                    className="operator-icon-btn"
                    onClick={() =>
                      void copyText("pairing-code", issuedEnrollment.code, "已复制一次性配对码")
                    }
                    type="button"
                  >
                    {copiedKey === "pairing-code" ? <Check size={14} /> : <Copy size={14} />}
                    复制配对码
                  </button>
                </div>
                <div className="operator-device-method-head">
                  <small>或在目标终端直接运行：</small>
                  <button
                    className="operator-icon-btn"
                    onClick={() =>
                      void copyText(
                        "pairing-cmd",
                        `printf '%s' ${shellSingleQuote(issuedEnrollment.code)} | roll companion enroll --code-stdin --workspace /path/to/your/workspace`,
                        "已复制手动绑定命令",
                      )
                    }
                    type="button"
                  >
                    {copiedKey === "pairing-cmd" ? <Check size={14} /> : <Copy size={14} />}
                    复制完整命令
                  </button>
                </div>
                <pre className="operator-device-code">
                  {`printf '%s' ${shellSingleQuote(issuedEnrollment.code)} | roll companion enroll --code-stdin --workspace /path/to/your/workspace`}
                </pre>
              </div>
            ) : null}

            {actionError ? <p className="operator-error">{actionError}</p> : null}
          </div>

          <div className="operator-panel">
            <div className="operator-panel-title">
              <Laptop size={18} />
              已绑定设备
            </div>

            {relayStatusUnavailable ? (
              <p className="operator-device-warn">
                暂时无法连接 Relay 获取实时在线状态，下方展示已记录的绑定信息，请稍后刷新。
              </p>
            ) : null}

            {loadError ? <p className="operator-error">{loadError}</p> : null}

            {loading ? (
              <div className="operator-empty-state">
                <Loader2 className="spin" size={18} />
                <span>正在读取设备列表与实时在线状态</span>
              </div>
            ) : activeWorkspaces.length === 0 && !loadError ? (
              <div className="operator-empty-state">
                <Laptop size={18} />
                <span>当前账号尚未绑定任何 Companion 设备</span>
              </div>
            ) : (
              <div className="operator-token-list">
                {activeWorkspaces.map((item) => {
                  const isEditing = editingWorkspaceId === item.workspaceId;
                  const statusTone =
                    item.status === "paired" ? (item.online ? "online" : "offline") : "pending";
                  const statusLabel =
                    item.status === "paired" ? (item.online ? "在线" : "离线") : "等待终端兑换";

                  return (
                    <article className="operator-token-item operator-device-item" key={item.id}>
                      <header>
                        <div className="operator-device-title-wrap">
                          <span className={`operator-device-badge ${statusTone}`}>
                            <span className="operator-device-dot" />
                            {statusLabel}
                          </span>
                          {isEditing ? (
                            <div className="operator-device-edit-row">
                              <input
                                disabled={savingNameId === item.workspaceId}
                                maxLength={128}
                                onChange={(event) => setEditingName(event.target.value)}
                                placeholder="输入设备名称"
                                value={editingName}
                              />
                              <button
                                className="operator-secondary-btn"
                                disabled={savingNameId === item.workspaceId}
                                onClick={() => void handleSaveName(item.workspaceId)}
                                type="button"
                              >
                                {savingNameId === item.workspaceId ? (
                                  <Loader2 className="spin" size={14} />
                                ) : (
                                  <Check size={14} />
                                )}
                                保存
                              </button>
                              <button
                                className="operator-icon-btn"
                                disabled={savingNameId === item.workspaceId}
                                onClick={() => setEditingWorkspaceId(null)}
                                type="button"
                              >
                                <X size={14} />
                                取消
                              </button>
                            </div>
                          ) : (
                            <strong>{item.deviceName || "未命名设备"}</strong>
                          )}
                        </div>

                        <div className="operator-device-actions">
                          {!isEditing ? (
                            <button
                              className="operator-icon-btn"
                              disabled={Boolean(revokingId)}
                              onClick={() => startEditName(item)}
                              title="重命名设备"
                              type="button"
                            >
                              <Pencil size={14} />
                              重命名
                            </button>
                          ) : null}
                          <button
                            className="operator-icon-btn"
                            disabled={Boolean(revokingId)}
                            onClick={() => setPendingRevoke(item)}
                            title="解除设备绑定"
                            type="button"
                          >
                            {revokingId === item.workspaceId ? (
                              <Loader2 className="spin" size={14} />
                            ) : (
                              <Trash2 size={14} />
                            )}
                            解除绑定
                          </button>
                        </div>
                      </header>

                      <dl className="operator-device-meta">
                        <div>
                          <dt>Workspace ID</dt>
                          <dd>
                            <button
                              className="operator-device-copy-inline"
                              onClick={() =>
                                void copyText(
                                  `ws:${item.workspaceId}`,
                                  item.workspaceId,
                                  "已复制 Workspace ID",
                                )
                              }
                              title={item.workspaceId}
                              type="button"
                            >
                              <code>{shortUuid(item.workspaceId)}</code>
                              {copiedKey === `ws:${item.workspaceId}` ? (
                                <Check size={12} />
                              ) : (
                                <Copy size={12} />
                              )}
                            </button>
                          </dd>
                        </div>
                        <div>
                          <dt>平台</dt>
                          <dd>{formatPlatformLabel(item.platform)}</dd>
                        </div>
                        <div>
                          <dt>{item.status === "paired" ? "绑定时间" : "配对码过期"}</dt>
                          <dd>
                            {item.status === "paired"
                              ? formatDateTime(item.enrolledAt ?? item.createdAt)
                              : formatDateTime(item.codeExpiresAt)}
                          </dd>
                        </div>
                        {item.workspacePath ? (
                          <div className="operator-device-meta-wide">
                            <dt>本机目录</dt>
                            <dd>
                              <code>{item.workspacePath}</code>
                            </dd>
                          </div>
                        ) : null}
                      </dl>
                    </article>
                  );
                })}
              </div>
            )}

            {historyWorkspaces.length > 0 ? (
              <div className="operator-device-history">
                <button
                  className="operator-device-history-toggle"
                  onClick={() => setShowHistory((open) => !open)}
                  type="button"
                >
                  {showHistory ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  历史记录（已解除 / 已过期：{historyWorkspaces.length}）
                </button>

                {showHistory ? (
                  <div className="operator-token-list">
                    {historyWorkspaces.map((item) => (
                      <article
                        className="operator-token-item operator-device-item history"
                        key={item.id}
                      >
                        <header>
                          <div className="operator-device-title-wrap">
                            <span className="operator-device-badge muted">
                              {item.status === "revoked" ? "已解除" : "已过期"}
                            </span>
                            <strong>{item.deviceName || "未命名设备"}</strong>
                          </div>
                          <small>
                            {item.status === "revoked"
                              ? `解除于 ${formatDateTime(item.revokedAt ?? item.updatedAt)}`
                              : `过期于 ${formatDateTime(item.codeExpiresAt ?? item.updatedAt)}`}
                          </small>
                        </header>
                        <dl className="operator-device-meta">
                          <div>
                            <dt>Workspace ID</dt>
                            <dd>
                              <code>{shortUuid(item.workspaceId)}</code>
                            </dd>
                          </div>
                          <div>
                            <dt>平台</dt>
                            <dd>{formatPlatformLabel(item.platform)}</dd>
                          </div>
                          {item.workspacePath ? (
                            <div className="operator-device-meta-wide">
                              <dt>本机目录</dt>
                              <dd>
                                <code>{item.workspacePath}</code>
                              </dd>
                            </div>
                          ) : null}
                        </dl>
                      </article>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </section>
    </>
  );
}
