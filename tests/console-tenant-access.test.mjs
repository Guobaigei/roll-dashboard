import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { register } from "node:module";
import { test } from "node:test";
import { importJWK, jwtVerify } from "jose";

register("./typescript-loader.mjs", import.meta.url);

const { privateKey } = generateKeyPairSync("ed25519");
process.env.AUTH_JWT_PRIVATE_KEY_PEM = privateKey
  .export({
    type: "pkcs8",
    format: "pem",
  })
  .toString();
process.env.AUTH_JWT_KEY_ID = "test-console-key";
process.env.AUTH_ISSUER = "https://roll.test";
process.env.REPLY_AUTHORITY_BASE_URL = "https://mock.invalid";

const userId = randomUUID();
const readOnlyUserId = randomUUID();
const noReadScopeUserId = randomUUID();
const emptyUserId = randomUUID();

const grantRows = [
  {
    id: randomUUID(),
    userId,
    tenantIds: ["tenant-a", "tenant-missing"],
    scopes: ["tenant-config:read", "brand-sync:read"],
    note: "read",
    grantedByUserId: null,
    revokedAt: null,
    createdAt: new Date("2026-12-20T00:00:00.000Z"),
    updatedAt: new Date("2026-12-20T00:00:00.000Z"),
  },
  {
    id: randomUUID(),
    userId,
    tenantIds: ["tenant-b", "tenant-a"],
    scopes: [
      "tenant-config:write",
      "brand-sync:write",
      "reply-policy:read",
      "reply-policy:write",
      "reply-policy:validate",
    ],
    note: "write",
    grantedByUserId: null,
    revokedAt: null,
    createdAt: new Date("2026-12-21T00:00:00.000Z"),
    updatedAt: new Date("2026-12-21T00:00:00.000Z"),
  },
  {
    id: randomUUID(),
    userId,
    tenantIds: ["tenant-revoked"],
    scopes: ["tenant-config:read"],
    note: "revoked",
    grantedByUserId: null,
    revokedAt: new Date("2026-12-22T00:00:00.000Z"),
    createdAt: new Date("2026-12-21T00:00:00.000Z"),
    updatedAt: new Date("2026-12-22T00:00:00.000Z"),
  },
  {
    id: randomUUID(),
    userId: readOnlyUserId,
    tenantIds: ["tenant-a"],
    scopes: ["tenant-config:read"],
    note: "readonly",
    grantedByUserId: null,
    revokedAt: null,
    createdAt: new Date("2026-12-20T00:00:00.000Z"),
    updatedAt: new Date("2026-12-20T00:00:00.000Z"),
  },
  {
    id: randomUUID(),
    userId: noReadScopeUserId,
    tenantIds: ["tenant-a"],
    scopes: ["reply-feedback:write"],
    note: "no-read-scope",
    grantedByUserId: null,
    revokedAt: null,
    createdAt: new Date("2026-12-20T00:00:00.000Z"),
    updatedAt: new Date("2026-12-20T00:00:00.000Z"),
  },
];

globalThis.prisma = {
  userReplyAuthorityGrant: {
    findMany: async ({ where }) =>
      grantRows.filter(
        (row) =>
          row.userId === where.userId && (where.revokedAt === null ? row.revokedAt === null : true),
      ),
  },
};

const tenantAccess = await import("@/lib/console/tenant-access");
const { getJwksDocument } = await import("@/lib/auth/jwt");
const { consoleTenantApiUrl, consoleTenantPageUrl } = await import("@/lib/console/tenant-links");
const { createJsonLoader } = await import("@/lib/http/create-json-loader");

async function verifyBearerJwt(authHeader) {
  assert.ok(typeof authHeader === "string" && authHeader.startsWith("Bearer "));
  const token = authHeader.slice("Bearer ".length);
  const { keys } = await getJwksDocument();
  const key = await importJWK(keys[0], "EdDSA");
  const { payload } = await jwtVerify(token, key, {
    issuer: "https://roll.test",
    audience: "reply-authority",
  });
  return payload;
}

test("merges active grants, signs internal Ed25519 JWT, deduplicates and filters upstream tenants", async (t) => {
  const seenCalls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const payload = await verifyBearerJwt(init.headers.Authorization);
    seenCalls.push({ path: url.pathname, payload });
    if (url.pathname === "/tenants") {
      return Response.json({
        tenants: [
          { tenantId: "tenant-b", displayName: "租户 B", status: "active", ready: true },
          { tenantId: "tenant-a", displayName: "租户 A", status: "active", ready: true },
          { tenantId: "tenant-a", displayName: "租户 A 重复", status: "active", ready: true },
          { tenantId: "tenant-revoked", displayName: "已撤销", status: "active", ready: true },
          { tenantId: "tenant-foreign", displayName: "越权租户", status: "active", ready: true },
        ],
      });
    }
    return new Response(null, { status: 404 });
  });

  assert.equal(await tenantAccess.userHasGrantedTenants(userId), true);
  assert.equal(await tenantAccess.userHasGrantedTenants(emptyUserId), false);

  const list = await tenantAccess.getConsoleAccessibleTenants(userId);
  assert.equal(list.grantedTenantCount, 3);
  assert.equal(list.missingReadScope, false);
  assert.deepEqual(
    list.tenants.map((item) => item.tenantId),
    ["tenant-a", "tenant-b"],
  );
  assert.deepEqual(list.unavailableTenantIds, ["tenant-missing"]);
  assert.equal(list.tenants[0].access.canWrite, true);
  assert.equal(list.tenants[0].access.canSyncBrand, true);
  assert.equal(list.tenants[0].access.canReadReplyPolicy, true);

  assert.equal(seenCalls.length, 1);
  assert.equal(seenCalls[0].path, "/tenants");
  assert.equal(seenCalls[0].payload.sub, userId);
  assert.equal(seenCalls[0].payload.clientId, `roll-user:${userId}`);
  assert.deepEqual(seenCalls[0].payload.tenantIds, ["tenant-a", "tenant-b", "tenant-missing"]);
  assert.deepEqual(seenCalls[0].payload.scopes, ["tenant-config:read"]);
});

test("skips upstream requests when user has no grants or lacks tenant-config:read", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("should not call upstream");
  });

  const empty = await tenantAccess.getConsoleAccessibleTenants(emptyUserId);
  assert.equal(empty.grantedTenantCount, 0);
  assert.equal(empty.missingReadScope, false);
  assert.deepEqual(empty.tenants, []);

  const missingScope = await tenantAccess.getConsoleAccessibleTenants(noReadScopeUserId);
  assert.equal(missingScope.grantedTenantCount, 1);
  assert.equal(missingScope.missingReadScope, true);
  assert.deepEqual(missingScope.tenants, []);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("enforces tenant membership, scopes, input validation and least-privilege single-tenant JWTs", async (t) => {
  const seenCalls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const payload = await verifyBearerJwt(init.headers.Authorization);
    seenCalls.push({ path: url.pathname, method: init.method ?? "GET", payload });
    if (url.pathname.endsWith("/reply-policy")) {
      return Response.json({
        source: "tenant-file",
        policyVersion: "v1",
        policy: { persona: {} },
      });
    }
    return Response.json({
      tenantId: "tenant-a",
      displayName: "租户 A",
      status: "active",
      ready: true,
    });
  });

  await assert.rejects(tenantAccess.getConsoleTenantDetail(userId, "../etc/passwd"), {
    status: 400,
  });
  await assert.rejects(tenantAccess.getConsoleTenantDetail(userId, "tenant-revoked"), {
    status: 403,
  });
  await assert.rejects(tenantAccess.patchConsoleTenant(readOnlyUserId, "tenant-a", {}), {
    status: 403,
  });
  await assert.rejects(tenantAccess.syncConsoleTenantBrandConfig(readOnlyUserId, "tenant-a"), {
    status: 403,
  });
  await assert.rejects(tenantAccess.listConsoleTenantBrandSyncRuns(readOnlyUserId, "tenant-a"), {
    status: 403,
  });
  await assert.rejects(tenantAccess.getConsoleTenantReplyPolicy(readOnlyUserId, "tenant-a"), {
    status: 403,
  });
  assert.equal(seenCalls.length, 0);

  const detail = await tenantAccess.patchConsoleTenant(userId, "tenant-a", {
    displayName: "新名称",
  });
  assert.equal(detail.canWrite, true);
  assert.equal(seenCalls.length, 1);
  assert.equal(seenCalls[0].path, "/tenants/tenant-a");
  assert.deepEqual(seenCalls[0].payload.tenantIds, ["tenant-a"]);
  assert.deepEqual(seenCalls[0].payload.scopes, ["tenant-config:read", "tenant-config:write"]);

  const policy = await tenantAccess.getConsoleTenantReplyPolicy(userId, "tenant-a");
  assert.equal(policy.canWrite, true);
  assert.equal(policy.canValidate, true);
  assert.equal(seenCalls.length, 3);
  assert.deepEqual(seenCalls[1].payload.tenantIds, ["tenant-a"]);
  assert.deepEqual(seenCalls[1].payload.scopes, ["tenant-config:read", "reply-policy:read"]);
});

test("console tenant link builders omit tokenId and json loader deduplicates concurrent reads", async (t) => {
  assert.equal(consoleTenantPageUrl("chengdu-liujie"), "/console/tenants/chengdu-liujie");
  assert.equal(
    consoleTenantPageUrl("chengdu-liujie", "reply-policy"),
    "/console/tenants/chengdu-liujie/reply-policy",
  );
  assert.equal(
    consoleTenantApiUrl("chengdu-liujie", "brand-sync-runs"),
    "/api/console/tenants/chengdu-liujie/brand-sync-runs",
  );

  const fetchMock = t.mock.method(globalThis, "fetch", async (url) => Response.json({ url }));
  const load = createJsonLoader("读取失败");
  const a = consoleTenantApiUrl("tenant-a");
  const b = consoleTenantApiUrl("tenant-b");
  const results = await Promise.all([load(a), load(a), load(b)]);
  assert.deepEqual(
    results.map((item) => item.url),
    [a, a, b],
  );
  assert.equal(fetchMock.mock.callCount(), 2);
});
