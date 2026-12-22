import { redirect } from "next/navigation";

import { AuthShell } from "@/components/auth/AuthShell";
import { RegisterForm } from "@/components/auth/RegisterForm";
import { getCurrentUser } from "@/lib/auth/current-user";
import { sanitizeReturnTo } from "@/lib/auth/oauth";

export const dynamic = "force-dynamic";

type RegisterPageProps = {
  searchParams: Promise<{ invite?: string; next?: string }>;
};

export default async function RegisterPage({ searchParams }: RegisterPageProps) {
  const params = await searchParams;
  const returnTo = sanitizeReturnTo(params.next, "/operator");
  const user = await getCurrentUser();
  if (user) {
    redirect(returnTo);
  }

  return (
    <AuthShell
      copy="当前采用邀请制注册。请使用管理员签发的邀请码与手机号创建 Roll 统一账号。"
      eyebrow="Invite Only"
      mode="register"
      title="受邀创建账号"
    >
      <RegisterForm initialInvite={params.invite?.trim() ?? ""} returnTo={returnTo} />
    </AuthShell>
  );
}
