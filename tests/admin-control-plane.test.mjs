import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { register } from "node:module";
import { test } from "node:test";

register("./typescript-loader.mjs", import.meta.url);

process.env.AUTH_ISSUER = "https://roll.test";
process.env.REPLY_AUTHORITY_BASE_URL = "https://mock.invalid";

const adminA = randomUUID();
const adminB = randomUUID();
const memberId = randomUUID();
const disabledUserId = randomUUID();

function createFixtureStore() {
  const users = new Map([
    [
      adminA,
      {
        id: adminA,
        displayName: "Admin A",
        role: "admin",
        status: "active",
        passwordHash: "hash-a",
        createdAt: new Date("2026-12-20T00:00:00.000Z"),
        updatedAt: new Date("2026-12-20T00:00:00.000Z"),
        identities: [
          {
            id: randomUUID(),
            type: "phone",
            identifier: "+8618500000001",
            isPrimary: true,
            verifiedAt: null,
          },
        ],
        recruiterBindings: [],
        replyAuthorityGrants: [],
        authSessions: [],
        companionWorkspaces: [],
        passwordSetupTokens: [],
      },
    ],
    [
      adminB,
      {
        id: adminB,
        displayName: "Admin B",
        role: "admin",
        status: "active",
        passwordHash: "hash-b",
        createdAt: new Date("2026-12-20T00:00:00.000Z"),
        updatedAt: new Date("2026-12-20T00:00:00.000Z"),
        identities: [
          {
            id: randomUUID(),
            type: "phone",
            identifier: "+8618500000002",
            isPrimary: true,
            verifiedAt: null,
          },
        ],
        recruiterBindings: [],
        replyAuthorityGrants: [],
        authSessions: [],
        companionWorkspaces: [],
        passwordSetupTokens: [],
      },
    ],
    [
      memberId,
      {
        id: memberId,
        displayName: "Migrated Member",
        role: "user",
        status: "active",
        passwordHash: null,
        createdAt: new Date("2026-12-21T00:00:00.000Z"),
        updatedAt: new Date("2026-12-21T00:00:00.000Z"),
        identities: [
          {
            id: randomUUID(),
            type: "email",
            identifier: "member@duliday.com",
            isPrimary: true,
            verifiedAt: null,
          },
        ],
        recruiterBindings: [],
        replyAuthorityGrants: [],
        authSessions: [],
        companionWorkspaces: [],
        passwordSetupTokens: [],
      },
    ],
    [
      disabledUserId,
      {
        id: disabledUserId,
        displayName: "Disabled User",
        role: "user",
        status: "disabled",
        passwordHash: "hash-d",
        createdAt: new Date("2026-12-21T00:00:00.000Z"),
        updatedAt: new Date("2026-12-21T00:00:00.000Z"),
        identities: [],
        recruiterBindings: [],
        replyAuthorityGrants: [],
        authSessions: [],
        companionWorkspaces: [],
        passwordSetupTokens: [],
      },
    ],
  ]);

  const sessions = [
    { id: randomUUID(), userId: memberId, revokedAt: null },
    { id: randomUUID(), userId: memberId, revokedAt: null },
    { id: randomUUID(), userId: adminA, revokedAt: null },
  ];

  const setupTokens = [
    {
      id: randomUUID(),
      userId: memberId,
      tokenHash: "old-token-hash",
      purpose: "migration_setup",
      consumedAt: null,
      expiresAt: new Date("2026-12-30T00:00:00.000Z"),
    },
  ];

  const grants = [{ tenantIds: ["tenant-b", "tenant-a"] }, { tenantIds: ["tenant-a", "tenant-c"] }];

  const tx = {
    rollUser: {
      findUnique: async ({ where }) => users.get(where.id) ?? null,
      count: async ({ where }) =>
        [...users.values()].filter(
          (user) =>
            (!where?.role || user.role === where.role) &&
            (!where?.status || user.status === where.status),
        ).length,
      update: async ({ where, data }) => {
        const user = users.get(where.id);
        Object.assign(user, data, { updatedAt: new Date() });
        return user;
      },
    },
    authSession: {
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const session of sessions) {
          if (session.userId === where.userId && session.revokedAt === null) {
            session.revokedAt = data.revokedAt;
            count += 1;
          }
        }
        return { count };
      },
    },
    passwordSetupToken: {
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const token of setupTokens) {
          if (token.userId === where.userId && token.consumedAt === null) {
            token.consumedAt = data.consumedAt;
            count += 1;
          }
        }
        return { count };
      },
      create: async ({ data }) => {
        const record = { id: randomUUID(), consumedAt: null, ...data };
        setupTokens.push(record);
        return record;
      },
    },
    userReplyAuthorityGrant: {
      findMany: async () => grants,
    },
  };

  return {
    users,
    sessions,
    setupTokens,
    prisma: {
      ...tx,
      $transaction: async (fn) => fn(tx),
    },
  };
}

const store = createFixtureStore();
globalThis.prisma = store.prisma;

const adminUsers = await import("@/lib/db/admin-users");
const tenantCatalog = await import("@/lib/console/tenant-catalog");

test("prevents admin self-demotion/self-disable and preserves at least one active admin", async () => {
  await assert.rejects(
    adminUsers.updateAdminUser({
      actorUserId: adminA,
      targetUserId: adminA,
      role: "operator",
    }),
    { status: 400, code: "SELF_MODIFICATION_FORBIDDEN" },
  );

  await assert.rejects(
    adminUsers.updateAdminUser({
      actorUserId: adminA,
      targetUserId: adminA,
      status: "disabled",
    }),
    { status: 400, code: "SELF_MODIFICATION_FORBIDDEN" },
  );

  // Admin A can demote Admin B when two active admins exist.
  const demoted = await adminUsers.updateAdminUser({
    actorUserId: adminA,
    targetUserId: adminB,
    role: "operator",
  });
  assert.equal(demoted.user.role, "operator");

  // Now Admin A is the last active admin; another actor cannot demote/disable Admin A.
  await assert.rejects(
    adminUsers.updateAdminUser({
      actorUserId: adminB,
      targetUserId: adminA,
      status: "disabled",
    }),
    { status: 409, code: "LAST_ADMIN_REQUIRED" },
  );
});

test("disabling a user revokes all active auth sessions in the same transaction", async () => {
  const result = await adminUsers.updateAdminUser({
    actorUserId: adminA,
    targetUserId: memberId,
    status: "disabled",
  });
  assert.equal(result.user.status, "disabled");
  assert.equal(result.revokedSessionCount, 2);
  assert.equal(
    store.sessions.filter((session) => session.userId === memberId && session.revokedAt === null)
      .length,
    0,
  );
  // Restore member active for subsequent setup-link test.
  await adminUsers.updateAdminUser({
    actorUserId: adminA,
    targetUserId: memberId,
    status: "active",
  });
});

test("issues one-time password setup link, invalidates prior tokens, stores hash only, and rejects disabled users", async () => {
  await assert.rejects(adminUsers.createAdminPasswordSetupLink({ targetUserId: disabledUserId }), {
    status: 400,
    code: "ACCOUNT_DISABLED",
  });

  const link = await adminUsers.createAdminPasswordSetupLink({
    targetUserId: memberId,
    expiresInDays: 5,
  });
  assert.equal(link.purpose, "migration_setup");
  assert.ok(link.setupUrl.startsWith("https://roll.test/setup-password?token="));

  const rawToken = new URL(link.setupUrl).searchParams.get("token");
  assert.ok(rawToken && rawToken.length >= 32);
  const expectedHash = createHash("sha256").update(rawToken).digest("hex");

  const memberTokens = store.setupTokens.filter((token) => token.userId === memberId);
  assert.equal(memberTokens.length, 2);
  assert.notEqual(memberTokens[0].consumedAt, null);
  assert.equal(memberTokens[1].consumedAt, null);
  assert.equal(memberTokens[1].tokenHash, expectedHash);
  assert.notEqual(memberTokens[1].tokenHash, rawToken);

  const resetLink = await adminUsers.createAdminPasswordSetupLink({
    targetUserId: adminA,
  });
  assert.equal(resetLink.purpose, "admin_reset");
});

test("loads tenant catalog from reply-authority when configured and falls back cleanly otherwise", async (t) => {
  delete process.env.REPLY_AUTHORITY_ADMIN_TOKEN;
  const fallback = await tenantCatalog.getAdminTenantCatalog();
  assert.equal(fallback.source, "fallback");
  assert.deepEqual(
    fallback.tenants.map((item) => item.tenantId),
    ["tenant-a", "tenant-b", "tenant-c"],
  );
  assert.ok(fallback.warning);

  process.env.REPLY_AUTHORITY_ADMIN_TOKEN = "test-admin-secret";
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url.pathname, "/tenants");
    assert.equal(init.headers.Authorization, "Bearer test-admin-secret");
    return Response.json({
      tenants: [
        { tenantId: "z-tenant", displayName: "Z 租户", status: "active", ready: true },
        { tenantId: "a-tenant", displayName: "A 租户", status: "active", ready: true },
        { tenantId: "a-tenant", displayName: "A 重复", status: "active", ready: true },
      ],
    });
  });

  const live = await tenantCatalog.getAdminTenantCatalog();
  assert.equal(live.source, "reply-authority");
  assert.equal(live.warning, null);
  assert.deepEqual(
    live.tenants.map((item) => [item.tenantId, item.displayName]),
    [
      ["a-tenant", "A 租户"],
      ["z-tenant", "Z 租户"],
    ],
  );
});
