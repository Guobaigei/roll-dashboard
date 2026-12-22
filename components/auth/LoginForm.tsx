"use client";

import { ArrowRight, Loader2, Phone, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

import { RequestOverlay } from "@/components/ui/RequestOverlay";
import { readApiError } from "@/lib/http/read-api-error";

export function LoginForm({ returnTo = "/operator" }: { returnTo?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) {
      return;
    }

    setError(null);
    setLoading(true);

    try {
      const formData = new FormData(event.currentTarget);
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: formData.get("identifier"),
          password: formData.get("password"),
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
      setError("登录请求失败，请稍后重试");
      setLoading(false);
    }
  }

  const registerHref =
    returnTo && returnTo !== "/operator"
      ? `/register?next=${encodeURIComponent(returnTo)}`
      : "/register";

  return (
    <>
      <RequestOverlay active={loading} label="正在登录 Roll 账号" />
      <form aria-busy={loading} className="auth-form" onSubmit={onSubmit}>
        <div className="auth-form-heading">
          <span>ROLL_LOGIN</span>
          <h2>登录 Roll 账号</h2>
        </div>
        <label>
          <span>手机号（或邮箱）</span>
          <div className="auth-input-shell">
            <Phone size={17} />
            <input
              name="identifier"
              type="text"
              autoComplete="username"
              required
              placeholder="13800000000 或 name@company.com"
            />
          </div>
        </label>
        <label>
          <span>密码</span>
          <div className="auth-input-shell">
            <ShieldCheck size={17} />
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              placeholder="请输入密码"
            />
          </div>
        </label>
        {error ? <p className="auth-form-error">{error}</p> : null}
        <button className="auth-submit-btn" disabled={loading} type="submit">
          {loading ? <Loader2 className="spin" size={18} /> : <ArrowRight size={18} />}
          登录
        </button>
        <p className="auth-form-footnote">
          收到邀请码？<Link href={registerHref}>使用邀请码注册</Link>
        </p>
      </form>
    </>
  );
}
