"use client";

import { ArrowRight, BadgeCheck, KeyRound, Loader2, Mail, Phone, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

import { RequestOverlay } from "@/components/ui/RequestOverlay";
import { readApiError } from "@/lib/http/read-api-error";

export function RegisterForm({
  initialInvite = "",
  returnTo = "/console",
}: {
  initialInvite?: string;
  returnTo?: string;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) {
      return;
    }

    setError(null);
    const formData = new FormData(event.currentTarget);
    const phone = String(formData.get("phone") ?? "").trim();
    const email = String(formData.get("email") ?? "").trim();
    if (!phone && !email) {
      setError("请至少填写手机号（推荐）或邮箱");
      return;
    }
    setLoading(true);

    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inviteCode: formData.get("inviteCode"),
          phone: phone || undefined,
          email: email || undefined,
          password: formData.get("password"),
          displayName: formData.get("displayName") || undefined,
          bossUsername: formData.get("bossUsername") || undefined,
        }),
      });

      if (!response.ok) {
        setError(await readApiError(response));
        setLoading(false);
        return;
      }

      router.replace(returnTo);
      router.refresh();
    } catch {
      setError("注册请求失败，请稍后重试");
      setLoading(false);
    }
  }

  const loginHref =
    returnTo && returnTo !== "/console" ? `/login?next=${encodeURIComponent(returnTo)}` : "/login";

  return (
    <>
      <RequestOverlay active={loading} label="正在创建 Roll 账号" />
      <form aria-busy={loading} className="auth-form" onSubmit={onSubmit}>
        <div className="auth-form-heading">
          <span>INVITE_REGISTER</span>
          <h2>使用邀请码创建账号</h2>
        </div>
        <label>
          <span>邀请码（必填）</span>
          <div className="auth-input-shell">
            <KeyRound size={17} />
            <input
              defaultValue={initialInvite}
              name="inviteCode"
              required
              placeholder="ROLL-XXXX-XXXX-XXXX-XXXX"
            />
          </div>
        </label>
        <label>
          <span>手机号（主登录方式，推荐）</span>
          <div className="auth-input-shell">
            <Phone size={17} />
            <input name="phone" type="tel" autoComplete="tel" placeholder="13800000000" />
          </div>
        </label>
        <label>
          <span>邮箱（可选）</span>
          <div className="auth-input-shell">
            <Mail size={17} />
            <input
              name="email"
              type="email"
              autoComplete="email"
              placeholder="可选，用于兼容邮箱登录"
            />
          </div>
        </label>
        <label>
          <span>显示名称（可选）</span>
          <div className="auth-input-shell">
            <UserRound size={17} />
            <input name="displayName" placeholder="例如：任思文" />
          </div>
        </label>
        <label>
          <span>密码</span>
          <div className="auth-input-shell">
            <BadgeCheck size={17} />
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              placeholder="至少 8 位"
            />
          </div>
        </label>
        <label>
          <span>Boss 招聘用户名（可选，运营用户可填）</span>
          <div className="auth-input-shell">
            <UserRound size={17} />
            <input name="bossUsername" placeholder="普通 CLI/Desktop 用户可留空" />
          </div>
        </label>
        {error ? <p className="auth-form-error">{error}</p> : null}
        <button className="auth-submit-btn" disabled={loading} type="submit">
          {loading ? <Loader2 className="spin" size={18} /> : <ArrowRight size={18} />}
          验证邀请码并注册
        </button>
        <p className="auth-form-footnote">
          还没有邀请码？<Link href="/apply?source=web_register">申请开通</Link> · 已有账号？
          <Link href={loginHref}>直接登录</Link>
        </p>
      </form>
    </>
  );
}
