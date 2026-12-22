import { AuthShell } from "@/components/auth/AuthShell";
import { SetupPasswordForm } from "@/components/auth/SetupPasswordForm";

export const dynamic = "force-dynamic";

export default async function SetupPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  const token = params.token?.trim() ?? "";

  if (!token) {
    return (
      <AuthShell
        copy="缺少一次性设密令牌，请联系管理员重新获取账号激活链接。"
        eyebrow="Account Activation"
        mode="setup"
        title="激活链接无效"
      >
        <div className="auth-form">
          <div className="auth-form-heading">
            <span>MISSING_TOKEN</span>
            <h2>缺少激活令牌</h2>
          </div>
          <p className="auth-form-error">请使用管理员提供的完整链接访问此页面。</p>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      copy="你的历史账号已迁入统一 Roll 账号体系。请设置登录密码，并可顺手绑定手机号作为主登录方式。"
      eyebrow="Account Activation"
      mode="setup"
      title="激活 Roll 统一账号"
    >
      <SetupPasswordForm token={token} />
    </AuthShell>
  );
}
