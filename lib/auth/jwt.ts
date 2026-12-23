import "server-only";

import { createPrivateKey, createPublicKey, type KeyObject, randomUUID } from "node:crypto";
import { exportJWK, importJWK, type JWK, jwtVerify, SignJWT } from "jose";

import type { RollUserRole } from "@/lib/auth/identifier";
import {
  formatReplyAuthorityClientId,
  REPLY_AUTHORITY_AUDIENCE,
  REPLY_AUTHORITY_TOKEN_TTL_SECONDS,
  type ReplyAuthorityAuthScope,
} from "@/lib/auth/reply-authority-exchange";
import { ConfigError, UnauthorizedError } from "@/lib/http/errors";

export const ROLL_ACCESS_TOKEN_AUDIENCE = "roll-account";
export const ROLL_ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const ROLL_REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;

type SigningKeyBundle = {
  kid: string;
  privateKey: KeyObject;
  publicJwk: JWK;
};

let cachedSigningBundle: { rawKey: string; kid: string; bundle: SigningKeyBundle } | null = null;

export function getAuthIssuer(): string {
  const raw = process.env.AUTH_ISSUER?.trim() || "https://roll.duliday.com";
  return raw.replace(/\/+$/, "");
}

function normalizePem(raw: string): string {
  return raw
    .trim()
    .replace(/^"(.*)"$/, "$1")
    .replaceAll("\\n", "\n");
}

async function getSigningBundle(): Promise<SigningKeyBundle> {
  const rawKey = process.env.AUTH_JWT_PRIVATE_KEY_PEM?.trim();
  const kid = process.env.AUTH_JWT_KEY_ID?.trim() || "roll-auth-default";
  if (!rawKey) {
    throw new ConfigError("缺少 AUTH_JWT_PRIVATE_KEY_PEM 配置");
  }

  if (
    cachedSigningBundle &&
    cachedSigningBundle.rawKey === rawKey &&
    cachedSigningBundle.kid === kid
  ) {
    return cachedSigningBundle.bundle;
  }

  let privateKey: KeyObject;
  try {
    privateKey = createPrivateKey({
      key: normalizePem(rawKey),
      format: "pem",
    });
  } catch {
    throw new ConfigError("AUTH_JWT_PRIVATE_KEY_PEM 格式无效，需要 Ed25519 PKCS#8 PEM 私钥");
  }

  if (privateKey.asymmetricKeyType !== "ed25519") {
    throw new ConfigError("AUTH_JWT_PRIVATE_KEY_PEM 必须为 Ed25519 私钥");
  }

  const publicKey = createPublicKey(privateKey);
  const jwk = await exportJWK(publicKey);
  const publicJwk: JWK = {
    ...jwk,
    kid,
    use: "sig",
    alg: "EdDSA",
  };

  const bundle: SigningKeyBundle = { kid, privateKey, publicJwk };
  cachedSigningBundle = { rawKey, kid, bundle };
  return bundle;
}

function parseAdditionalPublicJwks(): JWK[] {
  const raw = process.env.AUTH_JWT_ADDITIONAL_PUBLIC_JWKS?.trim();
  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is JWK =>
        typeof item === "object" &&
        item !== null &&
        "kty" in item &&
        typeof (item as { kty?: unknown }).kty === "string",
    );
  } catch {
    throw new ConfigError("AUTH_JWT_ADDITIONAL_PUBLIC_JWKS JSON 格式无效");
  }
}

export async function getJwksDocument(): Promise<{ keys: JWK[] }> {
  const { publicJwk } = await getSigningBundle();
  const additional = parseAdditionalPublicJwks().filter((jwk) => jwk.kid !== publicJwk.kid);
  return {
    keys: [publicJwk, ...additional],
  };
}

export type SignAccessTokenInput = {
  userId: string;
  sessionId: string;
  clientId: string;
  role: RollUserRole;
  scope: string;
};

export type VerifiedAccessToken = {
  userId: string;
  sessionId: string;
  clientId: string;
  role: RollUserRole;
  scope: string;
  expiresAt: number;
};

export async function signRollAccessToken(input: SignAccessTokenInput): Promise<{
  token: string;
  expiresIn: number;
  expiresAt: number;
}> {
  const { kid, privateKey } = await getSigningBundle();
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + ROLL_ACCESS_TOKEN_TTL_SECONDS;

  const token = await new SignJWT({
    sid: input.sessionId,
    cid: input.clientId,
    role: input.role,
    scope: input.scope,
  })
    .setProtectedHeader({ alg: "EdDSA", typ: "JWT", kid })
    .setIssuer(getAuthIssuer())
    .setSubject(input.userId)
    .setAudience(ROLL_ACCESS_TOKEN_AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(expiresAt)
    .sign(privateKey);

  return {
    token,
    expiresIn: ROLL_ACCESS_TOKEN_TTL_SECONDS,
    expiresAt: expiresAt * 1000,
  };
}

export type SignReplyAuthorityTokenInput = {
  userId: string;
  tenantIds: string[];
  scopes: ReplyAuthorityAuthScope[];
};

export async function signReplyAuthorityToken(input: SignReplyAuthorityTokenInput): Promise<{
  token: string;
  jti: string;
  expiresIn: number;
  expiresAt: number;
}> {
  const { kid, privateKey } = await getSigningBundle();
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + REPLY_AUTHORITY_TOKEN_TTL_SECONDS;
  const jti = randomUUID();

  const token = await new SignJWT({
    role: "client",
    clientId: formatReplyAuthorityClientId(input.userId),
    tenantIds: input.tenantIds,
    scopes: input.scopes,
  })
    .setProtectedHeader({ alg: "EdDSA", typ: "JWT", kid })
    .setIssuer(getAuthIssuer())
    .setSubject(input.userId)
    .setAudience(REPLY_AUTHORITY_AUDIENCE)
    .setJti(jti)
    .setIssuedAt(now)
    .setExpirationTime(expiresAt)
    .sign(privateKey);

  return {
    token,
    jti,
    expiresIn: REPLY_AUTHORITY_TOKEN_TTL_SECONDS,
    expiresAt: expiresAt * 1000,
  };
}

export async function verifyRollAccessToken(token: string): Promise<VerifiedAccessToken> {
  const { keys } = await getJwksDocument();
  const keyLookup = new Map<string, JWK>();
  for (const jwk of keys) {
    if (jwk.kid) {
      keyLookup.set(jwk.kid, jwk);
    }
  }

  try {
    const { payload } = await jwtVerify(
      token,
      async (protectedHeader) => {
        const candidate =
          (protectedHeader.kid ? keyLookup.get(protectedHeader.kid) : undefined) ?? keys[0];
        if (!candidate) {
          throw new UnauthorizedError("访问令牌签名密钥不可用");
        }
        return importJWK(candidate, "EdDSA");
      },
      {
        issuer: getAuthIssuer(),
        audience: ROLL_ACCESS_TOKEN_AUDIENCE,
        algorithms: ["EdDSA"],
      },
    );

    if (
      typeof payload.sub !== "string" ||
      typeof payload.sid !== "string" ||
      typeof payload.cid !== "string" ||
      typeof payload.exp !== "number"
    ) {
      throw new UnauthorizedError("访问令牌声明无效");
    }

    const role =
      payload.role === "admin" || payload.role === "operator" || payload.role === "user"
        ? payload.role
        : "user";

    return {
      userId: payload.sub,
      sessionId: payload.sid,
      clientId: payload.cid,
      role,
      scope: typeof payload.scope === "string" ? payload.scope : "openid profile",
      expiresAt: payload.exp * 1000,
    };
  } catch (error) {
    if (error instanceof ConfigError) {
      throw error;
    }
    throw new UnauthorizedError("访问令牌无效或已过期");
  }
}
