import { ChevronDown } from "lucide-react";

import type { ClientTokenInfo } from "@/lib/operator/access-types";
import { describeScope } from "@/lib/operator/scope-descriptions";

const statusLabels = {
  valid: "有效",
  invalid: "无效",
  unavailable: "暂时无法确认",
};

export function ClientTokenAccess({ token }: { token: ClientTokenInfo | null }) {
  const message =
    token?.status === "invalid" ? "请删除此令牌后，重新添加有效的客户端令牌。" : token?.message;

  return (
    <div className="operator-token-access">
      <dl>
        <div>
          <dt>令牌状态</dt>
          <dd aria-live="polite" data-status={token?.status}>
            {token ? statusLabels[token.status] : "正在读取授权信息…"}
          </dd>
        </div>
        {token?.status === "valid" ? (
          <>
            <div>
              <dt>Client ID</dt>
              <dd>{token.clientId || "未提供"}</dd>
            </div>
            <div>
              <dt>授权租户</dt>
              <dd>
                {token.tenants.length} 个
                {token.tenants.length > 0 ? (
                  <ul>
                    {token.tenants.map(({ tenantId, displayName }) => (
                      <li key={tenantId} title={tenantId}>
                        {displayName || tenantId}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </dd>
            </div>
            {token.scopes.length === 0 ? (
              <div>
                <dt>授权权限</dt>
                <dd>0 项</dd>
              </div>
            ) : null}
          </>
        ) : null}
      </dl>
      {token?.status === "valid" && token.scopes.length > 0 ? (
        <details>
          <summary>
            <span>授权权限</span>
            {token.scopes.length} 项
            <span>
              查看详情
              <ChevronDown aria-hidden="true" size={14} />
            </span>
          </summary>
          <dl className="operator-scope-list">
            {token.scopes.map((scope) => (
              <div key={scope}>
                <dt>{scope}</dt>
                <dd>{describeScope(scope)}</dd>
              </div>
            ))}
          </dl>
        </details>
      ) : null}
      {message ? <p>{message}</p> : null}
    </div>
  );
}
