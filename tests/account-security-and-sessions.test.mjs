import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import { test } from "node:test";

register("./typescript-loader.mjs", import.meta.url);

const { hashPassword, verifyPassword } = await import("@/lib/auth/password");

const userId = randomUUID();
const otherUserId = randomUUID();
const webFamily = randomUUID();
const cliFamily = randomUUID();
const desktopFamily = randomUUID();

const currentWebSessionId = randomUUID();
const cliSessionId = randomUUID();
const cliSiblingSessionId = randomUUID();
const desktopSessionId = randomUUID();
const otherUserSessionId = randomUUID();

const initialPasswordHash = await hashPassword("OldPassword123!");

const users = new Map([
  [
    userId,
    {
      id: userId,
      status: "active",
      passwordHash: initialPasswordHash,
    },
  ],
]);

const now = Date.now();
const sessions = [
  {
    id: currentWebSessionId,
    userId,
    familyId: webFamily,
    clientType: "web",
    clientId: "roll-web",
    deviceName: "Chrome macOS",
    lastUsedAt: new Date(now - 10_000),
    expiresAt: new Date(now + 3600_000),
    createdAt: new Date(now - 60_000),
    revokedAt: null,
  },
  {
    id: cliSessionId,
    userId,
    familyId: cliFamily,
    clientType: "cli",
    clientId: "roll-cli",
    deviceName: "MacBook-Pro (darwin)",
    lastUsedAt: new Date(now - 20_000),
    expiresAt: new Date(now + 3600_000),
    createdAt: new Date(now - 120_000),
    revokedAt: null,
  },
  {
    id: cliSiblingSessionId,
    userId,
    familyId: cliFamily,
    clientType: "cli",
    clientId: "roll-cli",
    deviceName: "MacBook-Pro (darwin)",
    lastUsedAt: new Date(now - 25_000),
    expiresAt: new Date(now + 3600_000),
    createdAt: new Date(now - 130_000),
    revokedAt: null,
  },
  {
    id: desktopSessionId,
    userId,
    familyId: desktopFamily,
    clientType: "desktop",
    clientId: "roll-desktop",
    deviceName: "Roll Desktop",
    lastUsedAt: new Date(now - 30_000),
    expiresAt: new Date(now + 3600_000),
    createdAt: new Date(now - 180_000),
    revokedAt: null,
  },
  {
    id: otherUserSessionId,
    userId: otherUserId,
    familyId: randomUUID(),
    clientType: "cli",
    clientId: "roll-cli",
    deviceName: "Other User Mac",
    lastUsedAt: new Date(now - 5_000),
    expiresAt: new Date(now + 3600_000),
    createdAt: new Date(now - 50_000),
    revokedAt: null,
  },
];

const deviceRows = [
  {
    id: randomUUID(),
    workspaceId: randomUUID(),
    deviceId: randomUUID(),
    deviceName: "成都运营电脑",
    workspacePath: "/Users/op/roll-work",
    platform: "darwin",
    status: "paired",
    enrolledAt: new Date(now - 3600_000),
    revokedAt: null,
    lastSyncedAt: new Date(now - 60_000),
    createdAt: new Date(now - 7200_000),
    updatedAt: new Date(now - 60_000),
    userId,
    user: {
      displayName: "思文",
      role: "admin",
      identities: [{ type: "phone", identifier: "+8618500003621" }],
    },
  },
  {
    id: randomUUID(),
    workspaceId: randomUUID(),
    deviceId: null,
    deviceName: "旧测试机",
    workspacePath: "/tmp/old",
    platform: "linux",
    status: "revoked",
    enrolledAt: null,
    revokedAt: new Date(now - 1000),
    lastSyncedAt: null,
    createdAt: new Date(now - 9000_000),
    updatedAt: new Date(now - 1000),
    userId: otherUserId,
    user: {
      displayName: "测试成员",
      role: "user",
      identities: [{ type: "email", identifier: "tester@duliday.com" }],
    },
  },
];

globalThis.prisma = {
  rollUser: {
    findUnique: async ({ where }) => users.get(where.id) ?? null,
    update: async ({ where, data }) => {
      const target = users.get(where.id);
      Object.assign(target, data);
      return target;
    },
  },
  authSession: {
    findMany: async ({ where }) =>
      sessions.filter(
        (item) =>
          item.userId === where.userId &&
          item.revokedAt === null &&
          (!where.expiresAt?.gt || item.expiresAt > where.expiresAt.gt),
      ),
    findFirst: async ({ where }) =>
      sessions.find((item) => item.id === where.id && item.userId === where.userId) ?? null,
    updateMany: async ({ where, data }) => {
      let count = 0;
      for (const item of sessions) {
        if (item.userId !== where.userId || item.revokedAt !== null) continue;
        if (
          where.familyId &&
          typeof where.familyId === "string" &&
          item.familyId !== where.familyId
        ) {
          continue;
        }
        if (
          where.familyId &&
          typeof where.familyId === "object" &&
          "not" in where.familyId &&
          item.familyId === where.familyId.not
        ) {
          continue;
        }
        if (
          where.id &&
          typeof where.id === "object" &&
          "not" in where.id &&
          item.id === where.id.not
        ) {
          continue;
        }
        item.revokedAt = data.revokedAt;
        count += 1;
      }
      return { count };
    },
  },
  userCompanionWorkspace: {
    findMany: async ({ where }) =>
      deviceRows.filter((row) => !where.status || row.status === where.status),
  },
};

const authSessions = await import("@/lib/db/auth-sessions");
const accountSecurity = await import("@/lib/db/account-security");
const adminDevices = await import("@/lib/db/admin-devices");

test("lists active sessions with current marker and revokes entire token family with ownership checks", async () => {
  const list = await authSessions.listUserActiveAuthSessions(userId, currentWebSessionId);
  assert.equal(list.length, 4);
  assert.equal(list.find((item) => item.id === currentWebSessionId)?.isCurrent, true);
  assert.equal(list.find((item) => item.id === cliSessionId)?.isCurrent, false);

  await assert.rejects(authSessions.revokeUserAuthSessionFamily(userId, otherUserSessionId), {
    status: 404,
    code: "SESSION_NOT_FOUND",
  });

  const revokedCli = await authSessions.revokeUserAuthSessionFamily(userId, cliSessionId);
  assert.equal(revokedCli.revokedCount, 2);

  const afterCliRevoke = await authSessions.listUserActiveAuthSessions(userId, currentWebSessionId);
  assert.deepEqual(
    afterCliRevoke.map((item) => item.id),
    [currentWebSessionId, desktopSessionId],
  );
});

test("changes password after verifying current password and optionally revokes other device sessions", async () => {
  await assert.rejects(
    accountSecurity.changeUserPassword({
      userId,
      currentSessionId: currentWebSessionId,
      currentPassword: "WrongPassword!",
      newPassword: "NewPassword456!",
      revokeOtherSessions: true,
    }),
    { status: 400, code: "INVALID_PASSWORD" },
  );

  await assert.rejects(
    accountSecurity.changeUserPassword({
      userId,
      currentSessionId: currentWebSessionId,
      currentPassword: "OldPassword123!",
      newPassword: "OldPassword123!",
      revokeOtherSessions: false,
    }),
    { status: 400, code: "PASSWORD_UNCHANGED" },
  );

  const changed = await accountSecurity.changeUserPassword({
    userId,
    currentSessionId: currentWebSessionId,
    currentPassword: "OldPassword123!",
    newPassword: "NewPassword456!",
    revokeOtherSessions: true,
  });
  assert.equal(changed.revokedSessionCount, 1);

  const updatedHash = users.get(userId).passwordHash;
  assert.equal(await verifyPassword(updatedHash, "NewPassword456!"), true);
  assert.equal(await verifyPassword(updatedHash, "OldPassword123!"), false);

  const remaining = await authSessions.listUserActiveAuthSessions(userId, currentWebSessionId);
  assert.deepEqual(
    remaining.map((item) => item.id),
    [currentWebSessionId],
  );
  // Other user's session must stay untouched.
  assert.equal(sessions.find((item) => item.id === otherUserSessionId)?.revokedAt, null);
});

test("lists global companion devices for admin diagnostics with status and search filtering", async () => {
  const all = await adminDevices.listAdminDevices();
  assert.equal(all.length, 2);
  assert.equal(all[0].userIdentifier, "185****3621");

  const pairedOnly = await adminDevices.listAdminDevices({ status: "paired" });
  assert.equal(pairedOnly.length, 1);
  assert.equal(pairedOnly[0].deviceName, "成都运营电脑");

  const byKeyword = await adminDevices.listAdminDevices({ q: "tester@" });
  assert.equal(byKeyword.length, 0); // masked email is te****@duliday.com, raw email not exposed
  const byDisplayName = await adminDevices.listAdminDevices({ q: "测试成员" });
  assert.equal(byDisplayName.length, 1);
});
