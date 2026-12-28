"use client";

import { Check, Copy, Loader2, Plus, RefreshCw, Ticket, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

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
import { ConsoleSelect } from "@/components/console/ui/ConsoleSelect";
import { consoleToast } from "@/components/console/ui/ConsoleToast";
import type { RollUserRole } from "@/lib/auth/identifier";
import type { InvitationSummary } from "@/lib/db/types";
import { formatDateTime } from "@/lib/format/date-time";
import { createJsonLoader } from "@/lib/http/create-json-loader";
import { readApiError } from "@/lib/http/read-api-error";

const fetchInvitationsOnce = createJsonLoader<{ invitations: InvitationSummary[] }>(
  "加载邀请码失败",
);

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

export function AdminInvitationsManager() {
  const [invitations, setInvitations] = useState<InvitationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("all");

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

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadInvitations = useCallback(async (isRefresh = false) => {
    const seq = ++reqSeqRef.current;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const body = await fetchInvitationsOnce("/api/admin/invitations");
      if (!mountedRef.current || seq !== reqSeqRef.current) return;
      setInvitations(body.invitations);
    } catch (loadError) {
      if (!mountedRef.current || seq !== reqSeqRef.current) return;
      setError(loadError instanceof Error ? loadError.message : "加载邀请码失败");
    } finally {
      if (mountedRef.current && seq === reqSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadInvitations(false);
  }, [loadInvitations]);

  const metrics = useMemo(() => {
    let active = 0;
    let revoked = 0;
    for (const item of invitations) {
      const state = invitationState(item).key;
      if (state === "active") active += 1;
      if (state === "revoked") revoked += 1;
    }
    return {
      total: invitations.length,
      active,
      inactive: invitations.length - active,
      revoked,
    };
  }, [invitations]);

  const filteredInvitations = useMemo(() => {
    return invitations.filter((item) => {
      const isActive = invitationState(item).key === "active";
      if (statusFilter === "active") return isActive;
      if (statusFilter === "inactive") return !isActive;
      return true;
    });
  }, [invitations, statusFilter]);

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
      setInvitations((current) => [body.invitation, ...current]);
      setCreating(false);
      consoleToast.success("邀请码已创建");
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
      const body = (await response.json()) as { invitation: InvitationSummary };
      setInvitations((current) =>
        current.map((item) => (item.id === body.invitation.id ? body.invitation : item)),
      );
      setRevokeTarget(null);
      consoleToast.success("邀请码已吊销");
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
          <h1 id="admin-invites-title">邀请码管理</h1>
          <p>当前注册采用邀请制。签发受控邀请码并一键复制注册链接发送给新成员。</p>
        </div>
        <div className="console-metrics">
          <div className="console-metric-card">
            <strong>{metrics.active}</strong>
            <span>有效可用</span>
          </div>
          <div className="console-metric-card">
            <strong>{metrics.total}</strong>
            <span>历史总计</span>
          </div>
        </div>
      </header>

      <div className="console-toolbar">
        <div className="console-toolbar-filters">
          <div className="console-filter-select">
            <ConsoleSelect
              ariaLabel="按状态筛选"
              onValueChange={setStatusFilter}
              options={STATUS_FILTER_OPTIONS}
              value={statusFilter}
            />
          </div>
        </div>
        <div className="console-row-actions">
          <ConsoleButton
            disabled={refreshing || loading}
            onClick={() => void loadInvitations(true)}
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
      ) : filteredInvitations.length === 0 ? (
        <ConsoleEmptyState
          action={
            <div className="console-row-actions">
              {statusFilter !== "all" ? (
                <ConsoleButton onClick={() => setStatusFilter("all")} size="sm" variant="secondary">
                  查看全部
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
              {filteredInvitations.map((item) => {
                const state = invitationState(item);
                const target = [item.boundPhone, item.boundEmail].filter(Boolean).join(" / ");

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
      )}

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
