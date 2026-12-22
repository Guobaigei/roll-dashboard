import "server-only";

import { z } from "zod";

import { AppError, ConfigError, UpstreamUnavailableError } from "@/lib/http/errors";
import {
  COMPANION_WORKSPACE_STATUSES,
  type RelayPairingSnapshot,
  type RelayWireVersion,
} from "@/lib/relay/schemas";

const RELAY_TIMEOUT_MS = 5_000;
const DEFAULT_RELAY_PUBLIC_HOST = "sponge-mcp.duliday.com";

const relayErrorBodySchema = z.object({
  code: z.string().min(1),
  retryable: z.boolean().optional(),
});

const relayEnrollmentResponseSchema = z.object({
  code: z.string().min(6),
  workspaceId: z.string().uuid(),
  expiresAt: z.string().min(1),
});

const relayBrowserSessionResponseSchema = z.object({
  connectUrl: z.string().regex(/^wss:\/\/\S+$/),
  expiresAt: z.string().min(1),
});

const relayPairingSchema = z.object({
  workspaceId: z.string().uuid(),
  deviceId: z.string().nullable(),
  subject: z.string().nullable(),
  name: z.string(),
  note: z.string(),
  status: z.enum(COMPANION_WORKSPACE_STATUSES),
  createdAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  consumedAt: z.string().nullable(),
  enrolledAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  updatedAt: z.string(),
  online: z.boolean(),
});

const relayPairingDetailSchema = z.object({
  pairing: relayPairingSchema,
});

export type RelayClientConfig = {
  internalBaseUrl: string;
  publicHost: string;
  apiKey: string;
  adminUser: string;
  adminPassword: string;
  adminOrigin: string;
};

type FetchImpl = typeof globalThis.fetch;

export function getRelayPublicHost(): string {
  const host = process.env.ROLL_RELAY_PUBLIC_HOST?.trim() || DEFAULT_RELAY_PUBLIC_HOST;
  return host.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

function readRelayClientConfig(): RelayClientConfig {
  const internalBaseUrl = process.env.ROLL_RELAY_INTERNAL_URL?.trim().replace(/\/+$/, "");
  const apiKey = process.env.ROLL_RELAY_API_KEY?.trim();
  const adminUser = process.env.ROLL_RELAY_ADMIN_USER?.trim();
  const adminPassword = process.env.ROLL_RELAY_ADMIN_PASSWORD?.trim();
  const publicHost = getRelayPublicHost();
  const adminOrigin =
    process.env.ROLL_RELAY_ADMIN_ORIGIN?.trim().replace(/\/+$/, "") || `https://${publicHost}`;

  if (!internalBaseUrl) {
    throw new ConfigError("缺少 ROLL_RELAY_INTERNAL_URL 配置");
  }
  if (!apiKey) {
    throw new ConfigError("缺少 ROLL_RELAY_API_KEY 配置");
  }
  if (!adminUser || !adminPassword) {
    throw new ConfigError("缺少 ROLL_RELAY_ADMIN_USER 或 ROLL_RELAY_ADMIN_PASSWORD 配置");
  }

  return {
    internalBaseUrl,
    publicHost,
    apiKey,
    adminUser,
    adminPassword,
    adminOrigin,
  };
}

function buildAdminAuthHeader(config: RelayClientConfig): string {
  const encoded = Buffer.from(`${config.adminUser}:${config.adminPassword}`, "utf8").toString(
    "base64",
  );
  return `Basic ${encoded}`;
}

async function parseErrorCode(response: Response): Promise<string | null> {
  try {
    const parsed = relayErrorBodySchema.safeParse(await response.json());
    return parsed.success ? parsed.data.code : null;
  } catch {
    return null;
  }
}

export class RollRelayClient {
  private readonly config: RelayClientConfig;
  private readonly fetchImpl: FetchImpl;

  constructor(config: RelayClientConfig, fetchImpl: FetchImpl = globalThis.fetch) {
    this.config = config;
    this.fetchImpl = fetchImpl;
  }

  get publicHost(): string {
    return this.config.publicHost;
  }

  private async request(path: string, init: RequestInit): Promise<Response> {
    try {
      return await this.fetchImpl(`${this.config.internalBaseUrl}${path}`, {
        ...init,
        cache: "no-store",
        signal: AbortSignal.timeout(RELAY_TIMEOUT_MS),
      });
    } catch {
      throw new UpstreamUnavailableError("Relay 服务暂时不可达，请稍后重试");
    }
  }

  async issueDeviceEnrollment(subject: string): Promise<{
    code: string;
    workspaceId: string;
    expiresAt: string;
    relayHost: string;
  }> {
    const response = await this.request("/v1/device-enrollments", {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.config.apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ subject }),
    });

    if (!response.ok) {
      const code = await parseErrorCode(response);
      if (response.status === 401 || response.status === 403) {
        throw new ConfigError("Relay 控制面凭证配置无效");
      }
      if (response.status === 429) {
        throw new AppError(429, "RATE_LIMITED", "Relay 配对请求过于频繁，请稍后再试");
      }
      throw new UpstreamUnavailableError(
        code ? `Relay 签发配对码失败 (${code})` : "Relay 签发配对码失败",
      );
    }

    const parsed = relayEnrollmentResponseSchema.safeParse(await response.json());
    if (!parsed.success) {
      throw new UpstreamUnavailableError("Relay 返回了格式无效的配对响应");
    }

    return {
      ...parsed.data,
      relayHost: this.config.publicHost,
    };
  }

  async createBrowserSession(input: {
    workspaceId: string;
    supportedRelayProtocolVersions?: RelayWireVersion[];
  }): Promise<{
    connectUrl: string;
    expiresAt: string;
  }> {
    const body: Record<string, unknown> = {
      workspaceId: input.workspaceId,
    };
    if (input.supportedRelayProtocolVersions && input.supportedRelayProtocolVersions.length > 0) {
      body.supportedRelayProtocolVersions = input.supportedRelayProtocolVersions;
    }

    const response = await this.request("/v1/browser-sessions", {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.config.apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const code = await parseErrorCode(response);
      if (response.status === 404 || code === "WORKSPACE_NOT_FOUND") {
        throw new AppError(404, "WORKSPACE_NOT_FOUND", "设备未完成绑定或已被解除绑定");
      }
      if (response.status === 409 || code === "RELAY_PROTOCOL_VERSION_UNSUPPORTED") {
        throw new AppError(
          409,
          "RELAY_PROTOCOL_VERSION_UNSUPPORTED",
          "当前设备 Companion 协议版本与请求的客户端版本不兼容",
        );
      }
      if (response.status === 401 || response.status === 403) {
        throw new ConfigError("Relay 控制面凭证配置无效");
      }
      throw new UpstreamUnavailableError("创建远程会话失败，请稍后重试");
    }

    const parsed = relayBrowserSessionResponseSchema.safeParse(await response.json());
    if (!parsed.success) {
      throw new UpstreamUnavailableError("Relay 返回了格式无效的会话响应");
    }

    return parsed.data;
  }

  async getPairing(workspaceId: string): Promise<RelayPairingSnapshot | null> {
    const response = await this.request(
      `/relay-admin/api/pairings/${encodeURIComponent(workspaceId)}`,
      {
        method: "GET",
        headers: {
          authorization: buildAdminAuthHeader(this.config),
        },
      },
    );

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new ConfigError("Relay 管理凭证配置无效");
      }
      throw new UpstreamUnavailableError("查询 Relay 设备状态失败");
    }

    const parsed = relayPairingDetailSchema.safeParse(await response.json());
    if (!parsed.success) {
      throw new UpstreamUnavailableError("Relay 返回了格式无效的设备状态");
    }

    return parsed.data.pairing;
  }

  async updatePairingName(workspaceId: string, name: string): Promise<void> {
    const response = await this.request(
      `/relay-admin/api/pairings/${encodeURIComponent(workspaceId)}`,
      {
        method: "PATCH",
        headers: {
          authorization: buildAdminAuthHeader(this.config),
          origin: this.config.adminOrigin,
          "x-relay-admin": "1",
          "content-type": "application/json",
        },
        body: JSON.stringify({ name }),
      },
    );

    if (response.status === 404) {
      return;
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new ConfigError("Relay 管理凭证配置无效");
      }
      throw new UpstreamUnavailableError("同步设备名称到 Relay 失败");
    }
  }

  async revokePairing(workspaceId: string): Promise<{ alreadyRevoked: boolean }> {
    const response = await this.request(
      `/relay-admin/api/pairings/${encodeURIComponent(workspaceId)}`,
      {
        method: "DELETE",
        headers: {
          authorization: buildAdminAuthHeader(this.config),
          origin: this.config.adminOrigin,
          "x-relay-admin": "1",
          "content-type": "application/json",
        },
        body: "{}",
      },
    );

    if (response.status === 404) {
      return { alreadyRevoked: true };
    }

    if (response.status === 409) {
      const code = await parseErrorCode(response);
      if (code === "PAIRING_REVOKED") {
        return { alreadyRevoked: true };
      }
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new ConfigError("Relay 管理凭证配置无效");
      }
      throw new UpstreamUnavailableError("吊销 Relay 设备绑定失败，请稍后重试");
    }

    return { alreadyRevoked: false };
  }
}

export function createRollRelayClient(fetchImpl?: FetchImpl): RollRelayClient {
  return new RollRelayClient(readRelayClientConfig(), fetchImpl);
}
