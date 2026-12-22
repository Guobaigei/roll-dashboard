import { redirect } from "next/navigation";

import { AuthShell } from "@/components/auth/AuthShell";
import { OAuthAuthorizeCard } from "@/components/auth/OAuthAuthorizeCard";
import { getCurrentUser } from "@/lib/auth/current-user";
import { maskEmail, maskPhone } from "@/lib/auth/identifier";
import { DEFAULT_OAUTH_SCOPE, getOAuthClient, isValidLoopbackRedirectUri } from "@/lib/auth/oauth";

export const dynamic = "force-dynamic";

type AuthorizeSearchParams = {
  client_id?: string;
  redirect_uri?: string;
  response_type?: string;
  state?: string;
  code_challenge?: string;
  code_challenge_method?: string;
  scope?: string;
  device_name?: string;
};

function buildCurrentAuthorizeUrl(params: AuthorizeSearchParams): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string" && value.length > 0) {
      query.set(key, value);
    }
  }
  const encoded = query.toString();
  return encoded ? `/oauth/authorize?${encoded}` : "/oauth/authorize";
}

export default async function OAuthAuthorizePage({
  searchParams,
}: {
  searchParams: Promise<AuthorizeSearchParams>;
}) {
  const params = await searchParams;
  const client = params.client_id ? getOAuthClient(params.client_id) : null;
  const redirectUri = params.redirect_uri ?? "";
  const state = params.state ?? "";
  const codeChallenge = params.code_challenge ?? "";
  const validRequest =
    client !== null &&
    params.response_type === "code" &&
    params.code_challenge_method === "S256" &&
    isValidLoopbackRedirectUri(redirectUri) &&
    state.length >= 8 &&
    state.length <= 256 &&
    codeChallenge.length >= 43 &&
    codeChallenge.length <= 128;

  if (!validRequest || !client) {
    return (
      <AuthShell
        copy="授权请求参数不完整或回调地址不在本机白名单范围内，请回到客户端重新发起登录。"
        eyebrow="OAuth2 PKCE"
        mode="authorize"
        title="无效的授权请求"
      >
        <div className="auth-form">
          <div className="auth-form-heading">
            <span>INVALID_REQUEST</span>
            <h2>无法继续授权</h2>
          </div>
          <p className="auth-form-error">
            请确认客户端版本正常，并仅通过 Roll CLI 或 Roll Desktop 发起本机登录。
          </p>
        </div>
      </AuthShell>
    );
  }

  const currentAuthorizeUrl = buildCurrentAuthorizeUrl(params);
  const user = await getCurrentUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(currentAuthorizeUrl)}`);
  }

  const identityLabel = maskPhone(user.phone) ?? maskEmail(user.email) ?? user.id.slice(0, 8);

  return (
    <AuthShell
      copy={`即将把当前登录的 Roll 账号授权给本机 ${client.displayName}。单设备会话可随时独立退出。`}
      eyebrow="Client Authorization"
      mode="authorize"
      title={`授权 ${client.displayName}`}
    >
      <OAuthAuthorizeCard
        clientDescription={client.description}
        clientDisplayName={client.displayName}
        clientId={client.clientId}
        codeChallenge={codeChallenge}
        currentAuthorizeUrl={currentAuthorizeUrl}
        deviceName={params.device_name?.trim().slice(0, 120) || undefined}
        redirectUri={redirectUri}
        scope={params.scope?.trim() || DEFAULT_OAUTH_SCOPE}
        state={state}
        userDisplayName={user.display_name}
        userIdentityLabel={identityLabel}
      />
    </AuthShell>
  );
}
