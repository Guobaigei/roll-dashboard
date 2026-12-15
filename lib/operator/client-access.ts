import "server-only";

import {
  listOperatorUserClientTokens,
  toSafeClientToken,
} from "@/lib/db/operator-user-client-tokens";
import type { OperatorUserClientTokenRow } from "@/lib/db/types";
import { ForbiddenError, UpstreamHttpError, UpstreamUnavailableError } from "@/lib/http/errors";
import {
  type ClientContext,
  requireScope,
  TENANT_READ,
  tenantGrants,
} from "@/lib/operator/access-rules";
import type {
  AccessibleTenant,
  ClientTokenInfo,
  TenantListResponse,
  TokenSource,
} from "@/lib/operator/access-types";
import { getAuthContext, listClientTenants } from "@/lib/reply-authority/client";
import { decryptClientToken } from "@/lib/security/client-token-vault";

function tokenSource(row: OperatorUserClientTokenRow): TokenSource {
  const { id, clientTokenLabel, fingerprint } = toSafeClientToken(row);
  return { tokenId: id, label: clientTokenLabel, fingerprint };
}

async function readClientAccess(row: OperatorUserClientTokenRow) {
  let clientToken: string;
  try {
    clientToken = decryptClientToken(row.client_token_ciphertext);
  } catch {
    throw new UpstreamUnavailableError("无法读取已保存的客户端令牌，请检查账号配置");
  }

  const context = await getAuthContext(clientToken).catch((error) => {
    if (error instanceof UpstreamHttpError && [401, 403].includes(error.status)) {
      throw new ForbiddenError("客户端令牌无效");
    }
    throw new UpstreamUnavailableError("暂时无法核实客户端令牌，请稍后重试");
  });

  if (context?.role === "admin") {
    throw new ForbiddenError("后台仅支持客户端令牌");
  }
  if (
    context?.role !== "client" ||
    typeof context.clientId !== "string" ||
    !Array.isArray(context.tenantIds) ||
    !context.tenantIds.every((id) => typeof id === "string") ||
    !Array.isArray(context.scopes) ||
    !context.scopes.every((scope) => typeof scope === "string")
  ) {
    throw new UpstreamUnavailableError("客户端令牌授权信息不完整");
  }
  const clientContext: ClientContext = {
    role: "client",
    clientId: context.clientId,
    tenantIds: [...new Set(context.tenantIds)],
    scopes: [...new Set(context.scopes)],
  };
  return { clientToken, context: clientContext };
}

export async function authorizeTenant(
  userId: string,
  tenantId: string,
  tokenId: string,
  scope?: string,
) {
  const [row] = await listOperatorUserClientTokens(userId, tokenId);
  if (!row || row.id !== tokenId) {
    throw new ForbiddenError("客户端令牌已删除或不可用，请返回租户列表重新选择");
  }
  const { clientToken, context } = await readClientAccess(row).catch((error) => {
    if (error instanceof ForbiddenError) {
      throw new ForbiddenError(`${error.message}，请返回租户列表重新选择`);
    }
    throw error;
  });
  if (!context.tenantIds.includes(tenantId)) {
    throw new ForbiddenError("当前客户端令牌无权访问该租户，请返回租户列表重新选择");
  }
  requireScope(context, TENANT_READ);
  if (scope) requireScope(context, scope);
  return { clientToken, context, source: tokenSource(row) };
}

async function inspectToken(row: OperatorUserClientTokenRow) {
  const source = tokenSource(row);
  const info: ClientTokenInfo = {
    ...toSafeClientToken(row),
    status: "unavailable",
    clientId: null,
    tenants: [],
    scopes: [],
    message: null,
  };
  let grants: AccessibleTenant[] = [];
  try {
    const { context, clientToken } = await readClientAccess(row);
    info.status = "valid";
    info.clientId = context.clientId;
    info.scopes = context.scopes;
    info.tenants = context.tenantIds.map((tenantId) => ({ tenantId }));

    // A valid token can expose IDs and scopes even without permission to read names.
    requireScope(context, TENANT_READ);
    if (context.tenantIds.length) {
      const { tenants } = await listClientTenants(clientToken);
      grants = tenantGrants(context, source, tenants);
      const names = new Map(grants.map((grant) => [grant.tenantId, grant.displayName]));
      info.tenants = context.tenantIds.map((tenantId) => ({
        tenantId,
        displayName: names.get(tenantId),
      }));
    }
  } catch (error) {
    if (error instanceof ForbiddenError && info.status !== "valid") info.status = "invalid";
    info.message =
      error instanceof ForbiddenError || error instanceof UpstreamUnavailableError
        ? error.message
        : "暂时无法读取授权租户，请稍后重试";
  }
  return { source, info, grants };
}

async function inspectUserTokens(userId: string, tokenId?: string) {
  const rows = await listOperatorUserClientTokens(userId, tokenId);
  return Promise.all(rows.map(inspectToken));
}

export async function getClientTokenInfo(userId: string, tokenId?: string) {
  const results = await inspectUserTokens(userId, tokenId);
  return results.map(({ info }) => info);
}

export async function getAccessibleTenantsForUser(userId: string): Promise<TenantListResponse> {
  const results = await inspectUserTokens(userId);
  return {
    tenants: results
      .flatMap(({ grants }) => grants)
      .sort((a, b) => a.tenantId.localeCompare(b.tenantId)),
    warnings: results.flatMap(({ source, info }) =>
      info.message ? [{ ...source, message: info.message }] : [],
    ),
    tokenCount: results.length,
  };
}
