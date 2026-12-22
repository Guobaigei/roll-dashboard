import { redirect } from "next/navigation";

import { AuthShell } from "@/components/auth/AuthShell";
import { LoginForm } from "@/components/auth/LoginForm";
import { getCurrentUser } from "@/lib/auth/current-user";
import { sanitizeReturnTo } from "@/lib/auth/oauth";

export const dynamic = "force-dynamic";

type LoginPageProps = {
  searchParams: Promise<{ next?: string }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const returnTo = sanitizeReturnTo(params.next, "/operator");
  const user = await getCurrentUser();
  if (user) {
    redirect(returnTo);
  }

  return (
    <AuthShell
      copy="使用手机号（或邮箱）登录 Roll 统一账号，支持 Web 控制台、Roll CLI 与 Roll Desktop。"
      eyebrow="Roll Account"
      mode="login"
      title="Roll 统一登录"
    >
      <LoginForm returnTo={returnTo} />
    </AuthShell>
  );
}
