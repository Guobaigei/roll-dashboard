import type { Metadata, Viewport } from "next";
import Link from "next/link";

import "@/app/apply.css";

import { AccessRequestForm } from "@/components/apply/AccessRequestForm";
import { normalizeAccessRequestSource } from "@/lib/access-requests/schemas";

export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#faf9f7",
};

export const metadata: Metadata = {
  title: "申请开通账号 | Roll 花卷",
  description: "填写联系信息，获取 Roll（花卷）企业级 AI 招聘工作台专属邀请码。",
};

type ApplyPageProps = {
  searchParams: Promise<{ source?: string }>;
};

export default async function ApplyPage({ searchParams }: ApplyPageProps) {
  const params = await searchParams;
  const source = normalizeAccessRequestSource(params.source);

  return (
    <main className="apply-shell">
      <div className="apply-container">
        <header className="apply-header">
          <div className="apply-brand-row">
            <Link className="apply-brand" href="/">
              <span aria-hidden="true" className="apply-brand-mark">
                R
              </span>
              <span className="apply-brand-copy">
                <strong>ROLL AGENT</strong>
                <span>花卷 · AI 招聘服务工作台</span>
              </span>
            </Link>
            <span className="apply-invite-pill">邀请制</span>
          </div>

          <div className="apply-heading">
            <h1>申请获取专属邀请码</h1>
            <p>留下您的联系方式，我们的客户顾问会尽快与您沟通并开通 Roll 账号权限。</p>
          </div>
        </header>

        <AccessRequestForm source={source} />

        <p className="apply-footer-note">
          已有邀请码？<Link href="/register">立即注册</Link> · 已有账号？
          <Link href="/login">前往登录</Link>
        </p>
      </div>
    </main>
  );
}
