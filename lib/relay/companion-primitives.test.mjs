import assert from "node:assert/strict";
import test from "node:test";

import {
  ConfirmCompanionWorkspaceSchema,
  CreateBrowserSessionSchema,
  CreateCompanionEnrollmentSchema,
  deriveCompanionSyncPatch,
  formatRollRelaySubject,
  isRollRelaySubjectForUser,
  UpdateCompanionWorkspaceSchema,
} from "./schemas.ts";

test("formats and validates namespaced Roll Relay subjects without colliding with numeric legacy subjects", () => {
  const userId = "a90a8ff7-f463-4629-8a65-ad97c4034313";
  const subject = formatRollRelaySubject(userId);
  assert.equal(subject, `roll:${userId}`);
  assert.equal(isRollRelaySubjectForUser(subject, userId), true);
  assert.equal(isRollRelaySubjectForUser("5477", userId), false);
  assert.equal(isRollRelaySubjectForUser(userId, userId), false);
  assert.equal(isRollRelaySubjectForUser(null, userId), false);
});

test("validates enrollment, confirmation, rename, and browser session schemas", () => {
  const enroll = CreateCompanionEnrollmentSchema.parse({
    deviceName: "  MacBook Pro  ",
    workspacePath: "/Users/alice/workspace",
    platform: "darwin",
  });
  assert.equal(enroll.deviceName, "MacBook Pro");
  assert.equal(enroll.platform, "darwin");

  const emptyEnroll = CreateCompanionEnrollmentSchema.parse({ deviceName: "   " });
  assert.equal(emptyEnroll.deviceName, undefined);

  const confirm = ConfirmCompanionWorkspaceSchema.parse({
    deviceId: "11111111-1111-4111-8111-111111111111",
    deviceName: "Office Mac",
  });
  assert.equal(confirm.deviceId, "11111111-1111-4111-8111-111111111111");

  assert.throws(() => UpdateCompanionWorkspaceSchema.parse({ deviceName: "   " }));

  const session = CreateBrowserSessionSchema.parse({
    workspaceId: "22222222-2222-4222-8222-222222222222",
    supportedRelayProtocolVersions: ["1.4", "1.2"],
  });
  assert.deepEqual(session.supportedRelayProtocolVersions, ["1.4", "1.2"]);

  assert.throws(() =>
    CreateBrowserSessionSchema.parse({
      workspaceId: "22222222-2222-4222-8222-222222222222",
      supportedRelayProtocolVersions: ["1.2", "1.2"],
    }),
  );
});

test("derives local sync patches from Relay snapshots safely without regressing revoked records", () => {
  const now = new Date("2026-12-22T12:00:00.000Z");

  const pairedPatch = deriveCompanionSyncPatch(
    {
      status: "pending",
      deviceId: null,
      enrolledAt: null,
      revokedAt: null,
      codeExpiresAt: new Date("2026-12-22T12:15:00.000Z"),
    },
    {
      workspaceId: "22222222-2222-4222-8222-222222222222",
      deviceId: "11111111-1111-4111-8111-111111111111",
      subject: "roll:a90a8ff7-f463-4629-8a65-ad97c4034313",
      name: "Office Mac",
      note: "",
      status: "paired",
      createdAt: "2026-12-22T11:55:00.000Z",
      expiresAt: "2026-12-22T12:10:00.000Z",
      consumedAt: "2026-12-22T11:56:00.000Z",
      enrolledAt: "2026-12-22T11:56:00.000Z",
      revokedAt: null,
      updatedAt: "2026-12-22T11:56:00.000Z",
      online: true,
    },
    now,
  );
  assert.equal(pairedPatch.status, "paired");
  assert.equal(pairedPatch.online, true);
  assert.equal(pairedPatch.changed, true);
  assert.equal(pairedPatch.deviceId, "11111111-1111-4111-8111-111111111111");

  const expiredPatch = deriveCompanionSyncPatch(
    {
      status: "pending",
      deviceId: null,
      enrolledAt: null,
      revokedAt: null,
      codeExpiresAt: new Date("2026-12-22T11:59:00.000Z"),
    },
    null,
    now,
  );
  assert.equal(expiredPatch.status, "expired");
  assert.equal(expiredPatch.online, false);
  assert.equal(expiredPatch.changed, true);

  const revokedGuard = deriveCompanionSyncPatch(
    {
      status: "revoked",
      deviceId: "11111111-1111-4111-8111-111111111111",
      enrolledAt: new Date("2026-12-22T11:00:00.000Z"),
      revokedAt: new Date("2026-12-22T11:30:00.000Z"),
      codeExpiresAt: null,
    },
    {
      workspaceId: "22222222-2222-4222-8222-222222222222",
      deviceId: "11111111-1111-4111-8111-111111111111",
      subject: "roll:a90a8ff7-f463-4629-8a65-ad97c4034313",
      name: "Office Mac",
      note: "",
      status: "paired",
      createdAt: "2026-12-22T11:00:00.000Z",
      expiresAt: null,
      consumedAt: null,
      enrolledAt: "2026-12-22T11:00:00.000Z",
      revokedAt: null,
      updatedAt: "2026-12-22T11:00:00.000Z",
      online: true,
    },
    now,
  );
  assert.equal(revokedGuard.status, "revoked");
  assert.equal(revokedGuard.online, false);
});
