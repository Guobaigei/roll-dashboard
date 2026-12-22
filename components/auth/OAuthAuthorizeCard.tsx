"use client";

import { ArrowRight, CheckCircle2, Loader2, LogOut, ShieldCheck, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { RequestOverlay } from "@/components/ui/RequestOverlay";
import { readApiError } from "@/lib/http/read-api-error";

type OAuthAuthorizeCardProps = {
  clientId: string;
  clientDisplayName: string;
  clientDescription: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  scope: string;
  deviceName?: string;
  userDisplayName: string;
  userIdentityLabel: string;
  currentAuthorizeUrl: string;
};

export function OAuthAuthorizeCard({
  clientId,
  clientDisplayName,
  clientDescription,
  redirectUri,
  state,
  codeChallenge,
  scope,
  deviceName,
  userDisplayName,
  userIdentityLabel,
  currentAuthorizeUrl,
}: OAuthAuthorizeCardProps) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onApprove() {
    if (submitting || switching) {
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const response = await fetch("/api/oauth/authorize/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId,
          redirectUri,
          state,
          codeChallenge,
          codeChallengeMethod: "S256",
          scope,
          ...(deviceName ? { deviceName } : {}),
        }),
      });

      if (!response.ok) {
        setError(await readApiError(response));
        setSubmitting(false);
        return;
      }

      const body = (await response.json()) as { redirectUrl: string };
      window.location.assign(body.redirectUrl);
    } catch {
      setError("授权确认失败，请稍后重试");
      setSubmitting(false);
    }
  }

  function onDeny() {
    const callback = new URL(redirectUri);
    callback.searchParams.set("error", "access_denied");
    callback.searchParams.set("state", state);
    window.location.assign(callback.toString());
  }

  async function onSwitchAccount() {
    if (submitting || switching) {
      return;
    }

    setSwitching(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.replace(`/login?next=${encodeURIComponent(currentAuthorizeUrl)}`);
      router.refresh();
    } catch {
      setError("切换账号失败，请刷新页面后重试");
      setSwitching(false);
    }
  }

  return (
    <>
      <RequestOverlay active={submitting} label={`正在授权 ${clientDisplayName}`} />
      <div className="auth-form">
        <div className="auth-form-heading">
          <span>CLIENT_AUTHORIZATION</span>
          <h2>授权登录 {clientDisplayName}</h2>
        </div>

        <p style={{ margin: 0, color: "var(--fg-muted)", fontSize: "13px", lineHeight: 1.6 }}>
          {clientDescription}
        </p>

        <div
          style={{
            border: "1px solid var(--border)",
            borderRadius: "8px",
            padding: "12px 14px",
            display: "grid",
            gap: "6px",
            fontSize: "13px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <CheckCircle2 size={16} />
            <strong>{userDisplayName}</strong>
            <span style={{ color: "var(--fg-muted)" }}>{userIdentityLabel}</span>
          </div>
          {deviceName ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                color: "var(--fg-muted)",
              }}
            >
              <ShieldCheck size={15} />
              <span>设备：{deviceName}</span>
            </div>
          ) : null}
        </div>

        {error ? <p className="auth-form-error">{error}</p> : null}

        <button
          className="auth-submit-btn"
          disabled={submitting || switching}
          onClick={onApprove}
          type="button"
        >
          {submitting ? <Loader2 className="spin" size={18} /> : <ArrowRight size={18} />}
          确认授权给 {clientDisplayName}
        </button>

        <div
          style={{
            display: "flex",
            gap: "10px",
            justifyContent: "space-between",
            fontSize: "12px",
          }}
        >
          <button
            disabled={submitting || switching}
            onClick={onDeny}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              color: "var(--fg-muted)",
              cursor: "pointer",
            }}
            type="button"
          >
            <X size={14} />
            取消授权
          </button>
          <button
            disabled={submitting || switching}
            onClick={onSwitchAccount}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              color: "var(--fg-muted)",
              cursor: "pointer",
            }}
            type="button"
          >
            <LogOut size={14} />
            {switching ? "正在退出..." : "切换其他账号"}
          </button>
        </div>
      </div>
    </>
  );
}
