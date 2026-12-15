import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import { test } from "node:test";

register("./typescript-loader.mjs", import.meta.url);

process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");
process.env.REPLY_AUTHORITY_BASE_URL = "https://mock.invalid";

const { encryptClientToken, fingerprintClientToken } = await import(
  "@/lib/security/client-token-vault"
);
const userId = randomUUID();
function token(secret, owner = userId) {
  return {
    id: randomUUID(),
    userId: owner,
    clientTokenLabel: null,
    clientTokenCiphertext: encryptClientToken(secret),
    clientTokenFingerprint: fingerprintClientToken(secret),
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}
const reader = token("fixture-reader");
const writer = token("fixture-writer");
const expired = token("fixture-expired");
const foreign = token("fixture-foreign", randomUUID());
const rows = [reader, writer, expired, foreign];

globalThis.prisma = {
  operatorUserClientToken: {
    findMany: async ({ where }) =>
      rows.filter((row) => row.userId === where.userId && (!where.id || row.id === where.id)),
  },
};

const access = await import("@/lib/operator/access");
const { getAccessibleTenantsForUser, getClientTokenInfo } = await import(
  "@/lib/operator/client-access"
);
const { legacyTenantTarget, tenantApiUrl } = await import("@/lib/operator/tenant-links");
const { createJsonLoader } = await import("@/lib/http/create-json-loader");
const { requestTokenId } = await import("@/lib/operator/request-token-id");

function mockAuthority(t) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const auth = init.headers.Authorization;
    calls.push([auth, url.pathname]);
    if (auth === "Bearer fixture-expired") return new Response(null, { status: 401 });
    const writable = auth === "Bearer fixture-writer";
    if (url.pathname === "/auth/context") {
      return Response.json({
        role: "client",
        clientId: writable ? "writer" : "reader",
        tenantIds: writable ? ["shared", "single"] : ["shared"],
        scopes: writable
          ? [
              "tenant-config:read",
              "tenant-config:write",
              "brand-sync:read",
              "brand-sync:write",
              "reply-policy:write",
              "reply-policy:validate",
            ]
          : ["tenant-config:read", "reply-policy:read"],
      });
    }
    const tenant = { tenantId: "shared", displayName: "共享租户" };
    if (url.pathname === "/tenants") {
      // The BFF must still enforce tenantIds and collapse duplicates for each token.
      return Response.json({ tenants: [tenant, tenant, { tenantId: "single" }] });
    }
    if (url.pathname.endsWith("/reply-policy")) return Response.json({ source: "tenant-file" });
    return Response.json(tenant);
  });
  return calls;
}

test("unbound tenants retain independent grants and token errors stay isolated", async (t) => {
  mockAuthority(t);
  const result = await getAccessibleTenantsForUser(userId);
  assert.equal(result.tokenCount, 3);
  assert.deepEqual(
    result.tenants.map(({ tenantId, source, access }) => [
      tenantId,
      source.tokenId,
      access.canWrite,
    ]),
    [
      ["shared", reader.id, false],
      ["shared", writer.id, true],
      ["single", writer.id, true],
    ],
  );
  assert.deepEqual(
    result.warnings.map((warning) => warning.tokenId),
    [expired.id],
  );
  const tokens = await getClientTokenInfo(userId);
  assert.deepEqual(
    tokens.map((item) => item.status),
    ["valid", "valid", "invalid"],
  );
  assert.deepEqual(tokens[0].tenants, [{ tenantId: "shared", displayName: "共享租户" }]);
  assert.doesNotMatch(JSON.stringify({ result, tokens }), /fixture-|ciphertext/i);
});

test("no other grant can supply missing scopes, tenant membership or ownership", async (t) => {
  const calls = mockAuthority(t);
  const readOnly = [userId, "shared", reader.id];
  for (const fn of [
    access.patchAccessibleTenant,
    access.syncAccessibleTenantBrandConfig,
    access.listAccessibleTenantBrandSyncRuns,
    access.patchAccessibleTenantReplyPolicy,
    access.validateAccessibleTenantReplyPolicyPatch,
  ]) {
    await assert.rejects(fn(...readOnly, {}), { status: 403 });
  }
  await assert.rejects(access.getAccessibleTenantDetail(userId, "single", reader.id), {
    status: 403,
  });
  for (const id of [foreign.id, randomUUID(), expired.id]) {
    await assert.rejects(access.getAccessibleTenantDetail(userId, "shared", id), { status: 403 });
  }
  assert.ok(
    calls.every(
      ([auth, path]) =>
        path === "/auth/context" &&
        ["Bearer fixture-reader", "Bearer fixture-expired"].includes(auth),
    ),
  );
  const policy = await access.getAccessibleTenantReplyPolicy(...readOnly);
  assert.equal(policy.source, "tenant-file");
  assert.equal(policy.tokenSource.tokenId, reader.id);
  assert.equal(policy.canWrite, false);
  const saved = await access.patchAccessibleTenant(userId, "shared", writer.id, {});
  assert.equal(saved.canWrite, true);
  assert.deepEqual(calls.at(-1), ["Bearer fixture-writer", "/tenants/shared"]);
});

test("only legacy page links can auto-select one eligible source", async (t) => {
  mockAuthority(t);
  const { tenants } = await getAccessibleTenantsForUser(userId);
  assert.equal(
    legacyTenantTarget(tenants, "single").href,
    `/operator/tenants/single?tokenId=${writer.id}`,
  );
  assert.ok(legacyTenantTarget(tenants, "shared").message);
  assert.equal(
    legacyTenantTarget([tenants[0]], "shared", "reply-policy").href,
    `/operator/tenants/shared/reply-policy?tokenId=${reader.id}`,
  );
  assert.ok(legacyTenantTarget(tenants, "single", "reply-policy").message);
  assert.ok(legacyTenantTarget(tenants, "missing").message);
  for (const query of [
    "",
    "?tokenId=",
    "?tokenId=bad",
    `?tokenId=${reader.id}&tokenId=${writer.id}`,
  ]) {
    assert.throws(() => requestTokenId(new Request(`https://mock.invalid/${query}`)), {
      status: 400,
    });
  }
});

test("only concurrent requests with the same grant share a response", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async (url) => Response.json({ url }));
  const load = createJsonLoader("读取失败");
  const a = tenantApiUrl("shared", reader.id);
  const b = tenantApiUrl("shared", writer.id);
  const history = tenantApiUrl("shared", writer.id, "brand-sync-runs");
  const results = await Promise.all([load(a), load(a), load(b), load(history)]);
  assert.deepEqual(
    results.map((item) => item.url),
    [a, a, b, history],
  );
  assert.equal(fetch.mock.callCount(), 3);
  await load(a);
  assert.equal(fetch.mock.callCount(), 4);
});
