import "server-only";

import { generateOpaqueToken, sha256Hex } from "@/lib/auth/identifier";
import { DEFAULT_OAUTH_SCOPE, OAUTH_CODE_TTL_SECONDS } from "@/lib/auth/oauth";
import { prisma } from "@/lib/db/prisma";

export async function issueOAuthAuthorizationCode(input: {
  userId: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scope?: string;
  deviceName?: string;
}): Promise<{ code: string; expiresAt: Date }> {
  const rawCode = generateOpaqueToken(32);
  const expiresAt = new Date(Date.now() + OAUTH_CODE_TTL_SECONDS * 1000);

  await prisma.oAuthAuthorizationCode.create({
    data: {
      codeHash: sha256Hex(rawCode),
      userId: input.userId,
      clientId: input.clientId,
      redirectUri: input.redirectUri,
      codeChallenge: input.codeChallenge,
      scope: input.scope ?? DEFAULT_OAUTH_SCOPE,
      deviceName: input.deviceName ?? null,
      expiresAt,
    },
  });

  return { code: rawCode, expiresAt };
}

export type ConsumedOAuthCode = {
  userId: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
  deviceName: string | null;
};

/**
 * Atomically consumes a single-use PKCE authorization code.
 * Concurrent redemptions are prevented by the conditional updateMany predicate.
 */
export async function consumeOAuthAuthorizationCode(
  rawCode: string,
): Promise<ConsumedOAuthCode | null> {
  const codeHash = sha256Hex(rawCode);
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const claimed = await tx.oAuthAuthorizationCode.updateMany({
      where: {
        codeHash,
        consumedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        consumedAt: now,
      },
    });

    if (claimed.count !== 1) {
      return null;
    }

    const record = await tx.oAuthAuthorizationCode.findUnique({
      where: { codeHash },
    });

    if (!record) {
      return null;
    }

    return {
      userId: record.userId,
      clientId: record.clientId,
      redirectUri: record.redirectUri,
      codeChallenge: record.codeChallenge,
      scope: record.scope,
      deviceName: record.deviceName,
    };
  });
}
