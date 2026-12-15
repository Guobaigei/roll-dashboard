"use client";

import { AlertTriangle, KeyRound, Loader2, Plus, Trash2, X } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";

import { AccountProfileEditor } from "@/components/operator/AccountProfileEditor";
import { ClientTokenAccess } from "@/components/operator/ClientTokenAccess";
import { RequestOverlay } from "@/components/ui/RequestOverlay";
import { StatusToast } from "@/components/ui/StatusToast";
import { createJsonLoader } from "@/lib/http/create-json-loader";
import { readApiError } from "@/lib/http/read-api-error";
import type { ClientTokenInfo, SavedClientToken } from "@/lib/operator/access-types";

const fetchTokensOnce = createJsonLoader<{ clientTokens: ClientTokenInfo[] }>("客户端令牌请求失败");

async function fetchClientTokens(tokenId?: string) {
  const query = tokenId ? `?tokenId=${encodeURIComponent(tokenId)}` : "";
  const { clientTokens } = await fetchTokensOnce(`/api/operator/tokens${query}`);
  return clientTokens;
}

export function ClientTokenManager() {
  const [clientTokens, setClientTokens] = useState<(SavedClientToken | ClientTokenInfo)[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingDeleteToken, setPendingDeleteToken] = useState<SavedClientToken | null>(null);

  useEffect(() => {
    let cancelled = false;

    fetchClientTokens()
      .then((tokens) => {
        if (!cancelled) {
          setClientTokens(tokens);
        }
      })
      .catch((requestError) => {
        if (!cancelled) {
          setLoadError(requestError instanceof Error ? requestError.message : "客户端令牌请求失败");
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
  }, []);

  useEffect(() => {
    if (!notice) {
      return;
    }

    const timer = window.setTimeout(() => {
      setNotice(null);
    }, 2600);

    return () => {
      window.clearTimeout(timer);
    };
  }, [notice]);

  async function loadSavedTokenInfo(saved: SavedClientToken) {
    const tokens = await fetchClientTokens(saved.id).catch(() => []);
    const info: ClientTokenInfo = tokens.find((token) => token.id === saved.id) ?? {
      ...saved,
      status: "unavailable",
      clientId: null,
      tenants: [],
      scopes: [],
      message: "暂时无法读取授权信息，请刷新页面重试。",
    };
    // A token may have been deleted while its authorization details were loading.
    setClientTokens((current) => current.map((token) => (token.id === saved.id ? info : token)));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || submitting || deletingId) {
      return;
    }

    setError(null);
    setNotice(null);
    setSubmitting(true);

    try {
      const form = event.currentTarget;
      const formData = new FormData(form);
      const response = await fetch("/api/operator/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientToken: formData.get("clientToken"),
          clientTokenLabel: formData.get("clientTokenLabel") || undefined,
        }),
      });

      if (!response.ok) {
        setError(await readApiError(response));
        setSubmitting(false);
        return;
      }

      const body = (await response.json()) as { clientToken: SavedClientToken };
      setClientTokens((current) => [...current, body.clientToken]);
      setNotice("客户端令牌已保存");
      form.reset();
      setSubmitting(false);
      void loadSavedTokenInfo(body.clientToken);
    } catch {
      setError("客户端令牌保存失败，请稍后重试");
      setSubmitting(false);
    }
  }

  async function deleteClientToken(clientTokenId: string) {
    if (loading || submitting || deletingId) {
      return;
    }

    setError(null);
    setNotice(null);
    setDeletingId(clientTokenId);

    try {
      const response = await fetch(`/api/operator/tokens/${clientTokenId}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        setError(await readApiError(response));
        setPendingDeleteToken(null);
        setDeletingId(null);
        return;
      }

      setClientTokens((current) =>
        current.filter((clientToken) => clientToken.id !== clientTokenId),
      );
      setNotice("客户端令牌已删除");
      setPendingDeleteToken(null);
      setDeletingId(null);
    } catch {
      setError("客户端令牌删除失败，请稍后重试");
      setPendingDeleteToken(null);
      setDeletingId(null);
    }
  }

  return (
    <>
      <RequestOverlay
        active={submitting || Boolean(deletingId)}
        label={
          submitting
            ? "正在保存客户端令牌"
            : deletingId
              ? "正在删除客户端令牌"
              : "正在处理客户端令牌"
        }
      />
      {pendingDeleteToken ? (
        <div className="operator-confirm-backdrop" role="presentation">
          <div
            aria-labelledby="delete-client-token-title"
            aria-modal="true"
            className="operator-confirm-dialog"
            role="dialog"
          >
            <button
              aria-label="取消删除客户端令牌"
              className="operator-confirm-close"
              disabled={Boolean(deletingId)}
              onClick={() => setPendingDeleteToken(null)}
              type="button"
            >
              <X size={16} />
            </button>
            <div className="operator-confirm-icon">
              <AlertTriangle size={22} />
            </div>
            <div className="operator-confirm-copy">
              <h2 id="delete-client-token-title">确认删除客户端令牌？</h2>
              <p>删除后，这个令牌将不再参与租户读取、配置保存和数据同步。</p>
            </div>
            <div className="operator-confirm-target">
              <strong>{pendingDeleteToken.clientTokenLabel || "未命名客户端令牌"}</strong>
              <small>fp:{pendingDeleteToken.fingerprint}</small>
            </div>
            <div className="operator-confirm-actions">
              <button
                className="operator-secondary-btn"
                disabled={Boolean(deletingId)}
                onClick={() => setPendingDeleteToken(null)}
                type="button"
              >
                取消
              </button>
              <button
                className="operator-danger-btn"
                disabled={Boolean(deletingId)}
                onClick={() => deleteClientToken(pendingDeleteToken.id)}
                type="button"
              >
                {deletingId === pendingDeleteToken.id ? (
                  <Loader2 className="spin" size={16} />
                ) : (
                  <Trash2 size={16} />
                )}
                确认删除
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <section
        aria-busy={loading || submitting || Boolean(deletingId)}
        className="operator-shell"
        aria-labelledby="token-title"
      >
        <div className="operator-hero">
          <p className="eyebrow">CLIENT_TOKEN_VAULT</p>
          <h1 id="token-title">账号配置</h1>
          <p>每个客户端令牌独立授权。同一租户通过不同令牌访问时，可用的操作可能不同。</p>
        </div>

        <div className="operator-grid">
          <AccountProfileEditor />
          <StatusToast active={Boolean(notice)} message={notice ?? ""} />

          <form className="operator-panel operator-form operator-token-form" onSubmit={onSubmit}>
            <div className="operator-panel-title">
              <KeyRound size={18} />
              添加客户端令牌
            </div>
            <label>
              <span>客户端令牌备注</span>
              <input
                disabled={submitting || Boolean(deletingId)}
                name="clientTokenLabel"
                placeholder="例如：测试环境客户端令牌"
              />
            </label>
            <label>
              <span>客户端令牌</span>
              <input
                autoComplete="off"
                disabled={submitting || Boolean(deletingId)}
                name="clientToken"
                required
                type="password"
                placeholder="粘贴客户端令牌，保存后加密入库"
              />
            </label>
            {error ? <p className="operator-error">{error}</p> : null}
            <button
              className="auth-submit-btn"
              disabled={loading || submitting || Boolean(deletingId)}
              type="submit"
            >
              {submitting ? <Loader2 className="spin" size={18} /> : <Plus size={18} />}
              添加客户端令牌
            </button>
          </form>

          <div className="operator-panel">
            <div className="operator-panel-title">
              <KeyRound size={18} />
              已保存客户端令牌
            </div>
            {loadError ? <p className="operator-error">{loadError}</p> : null}
            {loading ? (
              <div className="operator-empty-state">
                <Loader2 className="spin" size={18} />
                <span>正在读取客户端令牌和授权信息</span>
              </div>
            ) : clientTokens.length === 0 && !loadError ? (
              <div className="operator-empty-state">
                <KeyRound size={18} />
                <span>暂无客户端令牌</span>
              </div>
            ) : (
              <div className="operator-token-list">
                {clientTokens.map((clientToken) => (
                  <article className="operator-token-item" key={clientToken.id}>
                    <header>
                      <div>
                        <strong>{clientToken.clientTokenLabel || "未命名客户端令牌"}</strong>
                        <small>fp:{clientToken.fingerprint}</small>
                      </div>
                      <button
                        className="operator-icon-btn"
                        disabled={submitting || Boolean(deletingId)}
                        onClick={() => setPendingDeleteToken(clientToken)}
                        title="删除客户端令牌"
                        type="button"
                      >
                        {deletingId === clientToken.id ? (
                          <Loader2 className="spin" size={16} />
                        ) : (
                          <Trash2 size={16} />
                        )}
                        删除
                      </button>
                    </header>
                    <ClientTokenAccess token={"status" in clientToken ? clientToken : null} />
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
