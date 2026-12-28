import { AccountProfileEditor } from "@/components/operator/AccountProfileEditor";

export default function ConsoleAccountPage() {
  return (
    <section className="console-page" aria-labelledby="console-account-title">
      <header className="console-page-header">
        <div>
          <p className="console-page-eyebrow">ACCOUNT_SETTINGS</p>
          <h1 id="console-account-title">账号与安全</h1>
          <p>管理个人资料、手机号与邮箱身份绑定及登录密码。旧静态客户端令牌已下线。</p>
        </div>
      </header>
      <AccountProfileEditor />
    </section>
  );
}
