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
            userId: adminA,
            type: "phone",
            identifier: "+8618500000001",
            isPrimary: true,
            verifiedAt: null,
            createdAt: new Date("2026-12-20T00:00:00.000Z"),
            updatedAt: new Date("2026-12-20T00:00:00.000Z"),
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

  const grants = [
    {
      id: randomUUID(),
      userId: memberId,
      tenantIds: ["tenant-b", "tenant-a"],
      scopes: ["tenant-config:read"],
      note: "oldest-active",
      revokedAt: null,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
    {
      id: randomUUID(),
      userId: adminA,
      tenantIds: ["tenant-a", "tenant-c"],
      scopes: ["tenant-config:read"],
      note: "admin-a",
      revokedAt: null,
      createdAt: new Date("2026-01-02T00:00:00.000Z"),
      updatedAt: new Date("2026-01-02T00:00:00.000Z"),
    },
  ];

  let adminLockQueue = Promise.resolve();

  const tx = {
    $queryRaw: async () => {
      // Simulate PostgreSQL SELECT ... FOR UPDATE row-lock serialization across concurrent txns.
      const wait = adminLockQueue;
      let release;
      adminLockQueue = new Promise((resolve) => {
        release = resolve;
      });
      await wait;
      const rows = [...users.values()]
        .filter((user) => user.role === "admin" && user.status === "active")
        .sort((left, right) => left.id.localeCompare(right.id))
        .map((user) => ({ id: user.id }));
      tx._releaseAdminLock = release;
      return rows;
    },
    rollUser: {
      findUnique: async ({ where, include }) => {
        const user = users.get(where.id);
        if (!user) return null;
        if (!include) return user;
        let userGrants = grants
          .filter((grant) => grant.userId === user.id)
          .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
        if (include.replyAuthorityGrants?.take) {
          userGrants = userGrants.slice(0, include.replyAuthorityGrants.take);
        }
        return {
          ...user,
          replyAuthorityGrants: userGrants,
        };
      },
      findUniqueOrThrow: async ({ where }) => {
        const user = users.get(where.id);
        if (!user) throw new Error("not found");
        return user;
      },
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
      findUnique: async ({ where }) =>
        setupTokens.find((token) => token.tokenHash === where.tokenHash) ?? null,
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const token of setupTokens) {
          if (
            (!where.id || token.id === where.id) &&
            (!where.userId || token.userId === where.userId) &&
            token.consumedAt === null
          ) {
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
      findMany: async (args) => {
        const where = args?.where;
        return grants.filter(
          (grant) =>
            (!where?.userId || grant.userId === where.userId) &&
            (where?.revokedAt === null ? grant.revokedAt === null : true),
        );
      },
    },
  };

  return {
    users,
    sessions,
    setupTokens,
    grants,
    prisma: {
      ...tx,
      $transaction: async (fn) => {
        const localTx = { ...tx, _releaseAdminLock: null };
        localTx.$queryRaw = async () => {
          const wait = adminLockQueue;
          let release;
          adminLockQueue = new Promise((resolve) => {
            release = resolve;
          });
          await wait;
          localTx._releaseAdminLock = release;
          return [...users.values()]
            .filter((user) => user.role === "admin" && user.status === "active")
            .sort((left, right) => left.id.localeCompare(right.id))
            .map((user) => ({ id: user.id }));
        };
        try {
          return await fn(localTx);
        } finally {
          localTx._releaseAdminLock?.();
        }
      },
    },
  };
}

const store = createFixtureStore();
globalThis.prisma = store.prisma;

const adminUsers = await import("@/lib/db/admin-users");
const rollUsers = await import("@/lib/db/roll-users");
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

  // Consuming an admin_reset link must revoke all prior active sessions for that user.
  const resetToken = new URL(resetLink.setupUrl).searchParams.get("token");
  assert.ok(resetToken);
  assert.equal(
    store.sessions.filter((session) => session.userId === adminA && session.revokedAt === null)
      .length,
    1,
  );
  await rollUsers.consumePasswordSetupToken({
    rawToken: resetToken,
    passwordHash: "reset-new-hash",
  });
  assert.equal(
    store.sessions.filter((session) => session.userId === adminA && session.revokedAt === null)
      .length,
    0,
  );
});

test("getAdminUserDetail computes effectiveGrant from all active grants even with >50 revoked grants", async () => {
  const baseLength = store.grants.length;
  try {
    for (let i = 0; i < 55; i += 1) {
      store.grants.push({
        id: randomUUID(),
        userId: memberId,
        tenantIds: [`revoked-tenant-${i}`],
        scopes: ["tenant-config:read"],
        note: "revoked",
        revokedAt: new Date("2026-06-01T00:00:00.000Z"),
        createdAt: new Date(Date.UTC(2026, 5, 1, 0, i)),
        updatedAt: new Date("2026-06-01T00:00:00.000Z"),
      });
    }

    const detail = await adminUsers.getAdminUserDetail(memberId);
    assert.equal(detail.grants.length, 50);
    assert.equal(detail.user.activeGrantCount, 1);
    assert.deepEqual(detail.effectiveGrant.tenantIds, ["tenant-a", "tenant-b"]);
  } finally {
    store.grants.splice(baseLength);
  }
});

test("serializes concurrent mutual admin disables via row lock so at least one active admin remains", async () => {
  // Restore Admin B to admin so both Admin A and Admin B are active admins.
  await adminUsers.updateAdminUser({
    actorUserId: adminA,
    targetUserId: adminB,
    role: "admin",
  });

  const results = await Promise.allSettled([
    adminUsers.updateAdminUser({
      actorUserId: adminA,
      targetUserId: adminB,
      status: "disabled",
    }),
    adminUsers.updateAdminUser({
      actorUserId: adminB,
      targetUserId: adminA,
      status: "disabled",
    }),
  ]);

  const fulfilled = results.filter((item) => item.status === "fulfilled");
  const rejected = results.filter((item) => item.status === "rejected");
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.code, "LAST_ADMIN_REQUIRED");

  const activeAdmins = [...store.users.values()].filter(
    (user) => user.role === "admin" && user.status === "active",
  );
  assert.equal(activeAdmins.length, 1);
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
