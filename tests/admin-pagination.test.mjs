import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import { test } from "node:test";

register("./typescript-loader.mjs", import.meta.url);

import {
  buildPageWindow,
  buildPaginationMeta,
  DEFAULT_PAGE_SIZE,
  hasPaginationQuery,
  MAX_PAGE_SIZE,
  parsePaginationParams,
} from "../lib/http/pagination.ts";

const mockPrisma = {
  rollUser: {},
  invitation: {},
  userCompanionWorkspace: {},
  userReplyAuthorityGrant: {},
  $queryRaw: async () => [],
};
globalThis.prisma = mockPrisma;

const adminUsers = await import("@/lib/db/admin-users");
const adminDevices = await import("@/lib/db/admin-devices");
const invitationsDb = await import("@/lib/db/invitations");
const grantsDb = await import("@/lib/db/reply-authority-grants");

test("pagination helpers parse bounds safely, clamp out-of-range pages, and format page windows", () => {
  assert.equal(hasPaginationQuery(new URLSearchParams("")), false);
  assert.equal(hasPaginationQuery(new URLSearchParams("page=2")), true);
  assert.equal(hasPaginationQuery(new URLSearchParams("pageSize=50")), true);

  assert.deepEqual(parsePaginationParams(new URLSearchParams("")), {
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
  });
  assert.deepEqual(parsePaginationParams(new URLSearchParams("page=-3&pageSize=999")), {
    page: 1,
    pageSize: MAX_PAGE_SIZE,
  });
  assert.deepEqual(parsePaginationParams(new URLSearchParams("page=3&pageSize=50")), {
    page: 3,
    pageSize: 50,
  });

  // Empty result still normalizes to page 1 / totalPages 1
  assert.deepEqual(buildPaginationMeta(0, 5, 20), {
    page: 1,
    pageSize: 20,
    total: 0,
    totalPages: 1,
  });

  // Out-of-bounds page clamps to last available page
  assert.deepEqual(buildPaginationMeta(45, 9, 20), {
    page: 3,
    pageSize: 20,
    total: 45,
    totalPages: 3,
  });

  assert.deepEqual(buildPageWindow(2, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(buildPageWindow(1, 10), [1, 2, "ellipsis", 10]);
  assert.deepEqual(buildPageWindow(5, 10), [1, "ellipsis", 4, 5, 6, "ellipsis", 10]);
  assert.deepEqual(buildPageWindow(10, 10), [1, "ellipsis", 9, 10]);
});

test("listAdminUsersPage paginates beyond 250 records, clamps stale pages, and preserves global summary", async () => {
  const rows = Array.from({ length: 265 }, (_, index) => {
    const id = randomUUID();
    const isAdmin = index === 0;
    const isDisabled = index % 10 === 9;
    const hasPassword = index % 5 !== 0;
    return {
      id,
      displayName: `User ${String(index + 1).padStart(3, "0")}`,
      role: isAdmin ? "admin" : "user",
      status: isDisabled ? "disabled" : "active",
      passwordHash: hasPassword ? "hashed" : null,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)),
      updatedAt: new Date(Date.UTC(2026, 0, 1, 0, index)),
      identities: [
        {
          id: randomUUID(),
          type: "phone",
          identifier: `+861380000${String(1000 + index)}`,
          isPrimary: true,
          verifiedAt: null,
        },
      ],
      recruiterBindings: [],
      replyAuthorityGrants: [],
      authSessions: [],
      companionWorkspaces: [],
      passwordSetupTokens: [],
    };
  });

  function matchWhere(user, where = {}) {
    if (where.role && user.role !== where.role) return false;
    if (where.status && user.status !== where.status) return false;
    if (where.passwordHash === null && user.passwordHash !== null) return false;
    if (where.OR) {
      const matched = where.OR.some((clause) => {
        if (clause.displayName?.contains) {
          return user.displayName.toLowerCase().includes(clause.displayName.contains.toLowerCase());
        }
        if (clause.identities?.some?.identifier?.contains) {
          const q = clause.identities.some.identifier.contains.toLowerCase();
          return user.identities.some((ident) => ident.identifier.toLowerCase().includes(q));
        }
        return false;
      });
      if (!matched) return false;
    }
    return true;
  }

  mockPrisma.rollUser = {
    count: async ({ where } = {}) => rows.filter((row) => matchWhere(row, where)).length,
    findMany: async ({ where, skip = 0, take = 20 } = {}) =>
      rows.filter((row) => matchWhere(row, where)).slice(skip, skip + take),
  };

  // Page 14 reaches records 261-265 (beyond the old hard 250 cap)
  const lastPage = await adminUsers.listAdminUsersPage({ page: 14, pageSize: 20 });
  assert.equal(lastPage.pagination.total, 265);
  assert.equal(lastPage.pagination.totalPages, 14);
  assert.equal(lastPage.pagination.page, 14);
  assert.equal(lastPage.users.length, 5);
  assert.equal(lastPage.users[0].displayName, "User 261");
  assert.equal(lastPage.summary.totalUsers, 265);
  assert.equal(lastPage.summary.activeAdmins, 1);

  // Requesting an out-of-range page clamps cleanly to the last page
  const clamped = await adminUsers.listAdminUsersPage({
    q: "User 265",
    page: 9,
    pageSize: 20,
  });
  assert.equal(clamped.pagination.total, 1);
  assert.equal(clamped.pagination.page, 1);
  assert.equal(clamped.users[0].displayName, "User 265");
  assert.equal(clamped.summary.totalUsers, 265);

  // Server-side pending_setup filter returns active users without password
  const pending = await adminUsers.listAdminUsersPage({
    status: "pending_setup",
    page: 1,
    pageSize: 20,
  });
  assert.ok(pending.users.every((user) => user.status === "active" && !user.hasPassword));
  assert.equal(pending.pagination.total, pending.summary.pendingSetupUsers);
});

test("listInvitationsPage filters active/inactive via field refs and paginates accurately", async () => {
  const now = Date.now();
  const maxUsesRef = Symbol("maxUses");
  const invites = Array.from({ length: 35 }, (_, index) => ({
    id: randomUUID(),
    codePrefix: `ROLL-${String(index + 1).padStart(4, "0")}`,
    role: "user",
    boundPhone: index === 34 ? "+8613912345678" : null,
    boundEmail: null,
    note: `batch-${index + 1}`,
    maxUses: 2,
    usedCount: index < 10 ? 2 : 0,
    expiresAt: new Date(now + (index < 15 ? 86_400_000 : -86_400_000)),
    revokedAt: index === 12 ? new Date(now - 1000) : null,
    createdAt: new Date(now - index * 1000),
  }));

  function evalClause(item, clause) {
    if (!clause || Object.keys(clause).length === 0) return true;
    if (clause.AND) return clause.AND.every((sub) => evalClause(item, sub));
    if (clause.OR) return clause.OR.some((sub) => evalClause(item, sub));
    if (clause.revokedAt === null && item.revokedAt !== null) return false;
    if (clause.revokedAt?.not === null && item.revokedAt === null) return false;
    if (clause.expiresAt?.gt && !(item.expiresAt > clause.expiresAt.gt)) return false;
    if (clause.expiresAt?.lte && !(item.expiresAt <= clause.expiresAt.lte)) return false;
    if (clause.usedCount?.lt === maxUsesRef && !(item.usedCount < item.maxUses)) return false;
    if (clause.usedCount?.gte === maxUsesRef && !(item.usedCount >= item.maxUses)) return false;
    if (clause.codePrefix?.contains) {
      return item.codePrefix.toLowerCase().includes(clause.codePrefix.contains.toLowerCase());
    }
    if (clause.boundPhone?.contains) {
      return (item.boundPhone ?? "")
        .toLowerCase()
        .includes(clause.boundPhone.contains.toLowerCase());
    }
    if (clause.boundEmail?.contains) {
      return (item.boundEmail ?? "")
        .toLowerCase()
        .includes(clause.boundEmail.contains.toLowerCase());
    }
    if (clause.note?.contains) {
      return (item.note ?? "").toLowerCase().includes(clause.note.contains.toLowerCase());
    }
    return true;
  }

  mockPrisma.invitation = {
    fields: { maxUses: maxUsesRef },
    count: async ({ where } = {}) => invites.filter((item) => evalClause(item, where)).length,
    findMany: async ({ where, skip = 0, take = 20 } = {}) =>
      invites.filter((item) => evalClause(item, where)).slice(skip, skip + take),
  };

  // Active invites: index 10..14 except index 12 (revoked) => 4 active
  const activePage = await invitationsDb.listInvitationsPage({
    status: "active",
    page: 1,
    pageSize: 20,
  });
  assert.equal(activePage.pagination.total, 4);
  assert.equal(activePage.summary.total, 35);
  assert.equal(activePage.summary.active, 4);
  assert.equal(activePage.summary.revoked, 1);

  // Search finds the 35th invite by boundPhone
  const searched = await invitationsDb.listInvitationsPage({
    q: "13912345678",
    page: 1,
    pageSize: 20,
  });
  assert.equal(searched.pagination.total, 1);
  assert.equal(searched.invitations[0].codePrefix, "ROLL-0035");
});

test("listAdminDevicesPage and listReplyAuthorityGrantsPage support DB-level search and pagination", async () => {
  const userA = randomUUID();
  const deviceRows = Array.from({ length: 28 }, (_, index) => ({
    id: randomUUID(),
    workspaceId: randomUUID(),
    deviceId: null,
    deviceName: `MacBook-${index + 1}`,
    workspacePath: `/work/project-${index + 1}`,
    platform: "darwin",
    status: index < 20 ? "paired" : "revoked",
    enrolledAt: new Date("2026-12-20T00:00:00.000Z"),
    revokedAt: index < 20 ? null : new Date("2026-12-21T00:00:00.000Z"),
    lastSyncedAt: new Date("2026-12-22T00:00:00.000Z"),
    createdAt: new Date("2026-12-20T00:00:00.000Z"),
    userId: userA,
    user: {
      displayName: "测试成员",
      role: "user",
      identities: [{ type: "phone", identifier: "+8613800138000" }],
    },
  }));

  function matchDevice(row, where = {}) {
    if (where.status && row.status !== where.status) return false;
    if (where.OR) {
      return where.OR.some((clause) => {
        if (clause.deviceName?.contains) {
          return row.deviceName.toLowerCase().includes(clause.deviceName.contains.toLowerCase());
        }
        if (clause.user?.identities?.some?.identifier?.contains) {
          const q = clause.user.identities.some.identifier.contains.toLowerCase();
          return row.user.identities.some((item) => item.identifier.toLowerCase().includes(q));
        }
        return false;
      });
    }
    return true;
  }

  mockPrisma.userCompanionWorkspace = {
    count: async ({ where } = {}) => deviceRows.filter((row) => matchDevice(row, where)).length,
    findMany: async ({ where, skip = 0, take = 20 } = {}) =>
      deviceRows.filter((row) => matchDevice(row, where)).slice(skip, skip + take),
  };

  const devicePage2 = await adminDevices.listAdminDevicesPage({ page: 2, pageSize: 20 });
  assert.equal(devicePage2.pagination.total, 28);
  assert.equal(devicePage2.pagination.totalPages, 2);
  assert.equal(devicePage2.devices.length, 8);
  assert.equal(devicePage2.summary.totalDevices, 28);
  assert.equal(devicePage2.summary.pairedDevices, 20);

  const byPhone = await adminDevices.listAdminDevicesPage({
    q: "13800138000",
    status: "revoked",
    page: 1,
    pageSize: 20,
  });
  assert.equal(byPhone.pagination.total, 8);

  const grantRows = Array.from({ length: 24 }, (_, index) => ({
    id: randomUUID(),
    userId: userA,
    tenantIds: [index === 23 ? "chengdu-liujie" : `tenant-${index}`],
    scopes: index === 23 ? ["reply-policy:write"] : ["tenant-config:read"],
    note: `grant-note-${index}`,
    grantedByUserId: null,
    revokedAt: null,
    createdAt: new Date("2026-12-20T00:00:00.000Z"),
    updatedAt: new Date("2026-12-20T00:00:00.000Z"),
    user: {
      displayName: "测试成员",
      role: "operator",
      identities: [{ type: "phone", identifier: "+8613800138000" }],
    },
    grantedBy: { displayName: "管理员" },
  }));

  mockPrisma.$queryRaw = async (_strings, likePattern) => {
    const keyword = String(likePattern).replaceAll("%", "").toLowerCase();
    return grantRows
      .filter((row) => row.tenantIds.some((id) => id.toLowerCase().includes(keyword)))
      .map((row) => ({ id: row.id }));
  };

  function matchGrant(row, where = {}) {
    if (where.userId && row.userId !== where.userId) return false;
    if (where.revokedAt === null && row.revokedAt !== null) return false;
    if (where.OR) {
      return where.OR.some((clause) => {
        if (clause.id?.in) return clause.id.in.includes(row.id);
        if (clause.scopes?.hasSome) {
          return row.scopes.some((scope) => clause.scopes.hasSome.includes(scope));
        }
        if (clause.note?.contains) {
          return (row.note ?? "").toLowerCase().includes(clause.note.contains.toLowerCase());
        }
        return false;
      });
    }
    return true;
  }

  mockPrisma.userReplyAuthorityGrant = {
    count: async ({ where } = {}) => grantRows.filter((row) => matchGrant(row, where)).length,
    findMany: async ({ where, skip = 0, take = 20 } = {}) =>
      grantRows.filter((row) => matchGrant(row, where)).slice(skip, skip + take),
  };

  // Substring search on tenantIds ("chengdu") and Chinese scope label ("修改回复策略") both work
  const byTenantSubstr = await grantsDb.listReplyAuthorityGrantsPage({
    q: "chengdu",
    page: 1,
    pageSize: 20,
  });
  assert.equal(byTenantSubstr.pagination.total, 1);
  assert.equal(byTenantSubstr.grants[0].tenantIds[0], "chengdu-liujie");

  const byChineseScope = await grantsDb.listReplyAuthorityGrantsPage({
    q: "修改回复策略",
    page: 1,
    pageSize: 20,
  });
  assert.equal(byChineseScope.pagination.total, 1);
  assert.equal(byChineseScope.grants[0].scopes[0], "reply-policy:write");
});
