"use client";

import { ArrowRight, BadgeCheck, Loader2, Phone, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

import { RequestOverlay } from "@/components/ui/RequestOverlay";
import { readApiError } from "@/lib/http/read-api-error";

export function SetupPasswordForm({ token }: { token: string }) {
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
    const password = String(formData.get("password") ?? "");
    const confirmPassword = String(formData.get("confirmPassword") ?? "");
    if (password !== confirmPassword) {
      setError("两次输入的密码不一致");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/auth/setup-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          password,
          phone: formData.get("phone") || undefined,
          displayName: formData.get("displayName") || undefined,
        }),
      });

      if (!response.ok) {
        setError(await readApiError(response));
        setLoading(false);
        return;
      }

      router.replace("/operator");
      router.refresh();
    } catch {
      setError("激活请求失败，请稍后重试");
      setLoading(false);
    }
  }

  return (
    <>
      <RequestOverlay active={loading} label="正在激活 Roll 账号" />
      <form aria-busy={loading} className="auth-form" onSubmit={onSubmit}>
        <div className="auth-form-heading">
          <span>SET_PASSWORD</span>
          <h2>设置登录密码</h2>
        </div>
        <label>
          <span>新密码</span>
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
          <span>确认新密码</span>
          <div className="auth-input-shell">
            <BadgeCheck size={17} />
            <input
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              placeholder="再次输入密码"
            />
          </div>
        </label>
        <label>
          <span>绑定手机号（推荐，可选）</span>
          <div className="auth-input-shell">
            <Phone size={17} />
            <input name="phone" type="tel" autoComplete="tel" placeholder="13800000000" />
          </div>
        </label>
        <label>
          <span>显示名称（可选）</span>
          <div className="auth-input-shell">
            <UserRound size={17} />
            <input name="displayName" placeholder="不修改可留空" />
          </div>
        </label>
        {error ? <p className="auth-form-error">{error}</p> : null}
        <button className="auth-submit-btn" disabled={loading} type="submit">
          {loading ? <Loader2 className="spin" size={18} /> : <ArrowRight size={18} />}
          完成激活并登录
        </button>
      </form>
    </>
  );
}
