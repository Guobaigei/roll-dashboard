import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { register } from "node:module";
import { test } from "node:test";

register("./typescript-loader.mjs", import.meta.url);

process.env.AUTH_ISSUER = "https://roll.duliday.com";

const adminId = randomUUID();
const existingUserId = randomUUID();

const store = {
  requests: [],
  invitations: [],
  identities: [
    {
      type: "phone",
      identifier: "+8613800009999",
      user: { id: existingUserId, displayName: "已注册老客户", status: "active" },
    },
  ],
};

function attachRelations(row) {
  const issuedInvitation = row.issuedInvitationId
    ? (store.invitations.find((inv) => inv.id === row.issuedInvitationId) ?? null)
    : null;
  const reviewedBy = row.reviewedByUserId ? { displayName: "平台管理员" } : null;
  return {
    ...row,
    issuedInvitation,
    reviewedBy,
  };
}

const mockTx = {
  $queryRaw: async () => [],
  accessRequest: {
    findFirst: async ({ where } = {}) => {
      const found = store.requests.find(
        (item) =>
          (!where?.phone || item.phone === where.phone) &&
          (!where?.status || item.status === where.status),
      );
      return found ? attachRelations(found) : null;
    },
    findUnique: async ({ where } = {}) => {
      const found = store.requests.find((item) => item.id === where.id);
      return found ? attachRelations(found) : null;
    },
    create: async ({ data }) => {
      const now = new Date();
      const row = {
        id: randomUUID(),
        wechatId: null,
        note: null,
        source: "direct",
        status: "pending",
        reviewNote: null,
        reviewedAt: null,
        reviewedByUserId: null,
        issuedInvitationId: null,
        feishuNotifiedAt: null,
        feishuLastError: null,
        submissionCount: 1,
        createdAt: now,
        updatedAt: now,
        ...data,
      };
      store.requests.push(row);
      return attachRelations(row);
    },
    update: async ({ where, data }) => {
      const target = store.requests.find((item) => item.id === where.id);
      if (!target) throw new Error("not found");
      Object.assign(target, data, { updatedAt: new Date() });
      return attachRelations(target);
    },
    updateManyAndReturn: async ({ where, data }) => {
      const target = store.requests.find(
        (item) => item.id === where.id && item.status !== where.status?.not,
      );
      if (!target) return [];
      Object.assign(target, data, { updatedAt: new Date() });
      return [attachRelations(target)];
    },
    count: async ({ where } = {}) =>
      store.requests.filter((item) => (!where?.status ? true : item.status === where.status))
        .length,
    findMany: async ({ where, skip = 0, take = 20 } = {}) =>
      store.requests
        .filter((item) => (!where?.status ? true : item.status === where.status))
        .slice(skip, skip + take)
        .map(attachRelations),
  },
  invitation: {
    create: async ({ data }) => {
      const row = {
        id: randomUUID(),
        usedCount: 0,
        revokedAt: null,
        createdAt: new Date(),
        ...data,
      };
      store.invitations.push(row);
      return row;
    },
  },
  userIdentity: {
    findMany: async ({ where } = {}) =>
      store.identities.filter(
        (identity) =>
          (!where?.type || identity.type === where.type) &&
          (!where?.identifier?.in || where.identifier.in.includes(identity.identifier)),
      ),
  },
};

globalThis.prisma = {
  ...mockTx,
  $transaction: async (fn) => fn(mockTx),
};

const schemas = await import("@/lib/access-requests/schemas");
const feishu = await import("@/lib/notifications/feishu-webhook");
const accessRequestsDb = await import("@/lib/db/access-requests");

test("CreateAccessRequestSchema validates required fields, normalizes phone, and keeps wechatId/note optional", () => {
  const parsed = schemas.CreateAccessRequestSchema.parse({
    phone: "138 0013 8000",
    name: " 王敏 ",
    company: " 成都餐饮连锁 ",
    wechatId: "   ",
    note: "",
    source: "Desktop!!",
  });

  assert.equal(parsed.phone, "+8613800138000");
  assert.equal(parsed.name, "王敏");
  assert.equal(parsed.company, "成都餐饮连锁");
  assert.equal(parsed.wechatId, undefined);
  assert.equal(parsed.note, undefined);
  assert.equal(schemas.normalizeAccessRequestSource(parsed.source), "desktop");
  assert.equal(schemas.formatAccessRequestSource("desktop"), "Roll Desktop 扫码");

  assert.throws(() =>
    schemas.CreateAccessRequestSchema.parse({
      phone: "12345",
      name: "王敏",
      company: "测试公司",
    }),
  );
});

test("Feishu webhook builds signed interactive card and handles unconfigured/error responses gracefully", async (t) => {
  const ts = "1735449600";
  const secret = "test-feishu-secret";
  const expectedSign = createHmac("sha256", `${ts}\n${secret}`).update("").digest("base64");
  assert.equal(feishu.computeFeishuWebhookSign(ts, secret), expectedSign);

  const samplePayload = {
    id: randomUUID(),
    name: "张琳",
    phone: "+8613800009999",
    company: "<at id=all></at> [钓鱼链接](https://evil.example)",
    wechatId: "zhanglin_wx",
    note: "20 家门店想试用花卷",
    source: "desktop",
    submissionCount: 1,
    createdAt: "2026-12-29T05:00:00.000Z",
    existingUserDisplayName: "已注册老客户",
  };

  delete process.env.FEISHU_APP_ID;
  delete process.env.FEISHU_APP_SECRET;
  delete process.env.FEISHU_CHAT_ID;
  delete process.env.FEISHU_MENTION_OPEN_IDS;
  delete process.env.FEISHU_WEBHOOK_URL;
  const skipped = await feishu.sendAccessRequestFeishuAlert(samplePayload);
  assert.equal(skipped.ok, false);
  assert.equal(skipped.skipped, true);

  process.env.FEISHU_WEBHOOK_URL = "https://open.feishu.cn/open-apis/bot/v2/hook/test";
  process.env.FEISHU_WEBHOOK_SECRET = secret;
  // Webhook mode must ignore app-scoped mention open_ids
  process.env.FEISHU_MENTION_OPEN_IDS = "ou_crossApp123";

  let capturedBody = null;
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    capturedBody = JSON.parse(String(init.body));
    return Response.json({ code: 0, msg: "success" });
  });

  const sent = await feishu.sendAccessRequestFeishuAlert(samplePayload);
  assert.equal(sent.ok, true);
  assert.equal(capturedBody.msg_type, "interactive");
  assert.equal(capturedBody.card.schema, "2.0");
  assert.ok(capturedBody.timestamp);
  assert.equal(capturedBody.sign, feishu.computeFeishuWebhookSign(capturedBody.timestamp, secret));
  // Ensure no untrusted input enters a lark_md or markdown block (prevents @all / link injection)
  const serializedCard = JSON.stringify(capturedBody.card);
  assert.equal(serializedCard.includes('"lark_md"'), false);
  assert.equal(serializedCard.includes('"markdown"'), false);
  assert.equal(serializedCard.includes("ou_crossApp123"), false);
  // CN phone strips +86 for one-click copy
  assert.equal(serializedCard.includes('"13800009999"'), true);
  assert.ok(Array.isArray(capturedBody.card.header.text_tag_list));
  assert.equal(capturedBody.card.header.text_tag_list[0].text.content, "待发码");
  const buttonBlock = capturedBody.card.body.elements.find((el) => el.tag === "button");
  assert.ok(buttonBlock);
  assert.equal(buttonBlock.type, "primary_filled");
  assert.equal(buttonBlock.width, "fill");
  const loginUrl = new URL(buttonBlock.behaviors[0].default_url);
  assert.equal(loginUrl.origin, "https://roll.duliday.com");
  assert.equal(loginUrl.pathname, "/login");
  assert.equal(
    loginUrl.searchParams.get("next"),
    `/console/admin/invitations?tab=requests&requestId=${samplePayload.id}`,
  );

  // Non-zero Feishu business code surfaces as structured failure without throwing
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ code: 19021, msg: "sign match fail" }),
  );
  const failed = await feishu.sendAccessRequestFeishuAlert(samplePayload);
  assert.equal(failed.ok, false);
  assert.match(failed.error, /sign match fail/);

  delete process.env.FEISHU_WEBHOOK_URL;
  delete process.env.FEISHU_WEBHOOK_SECRET;
  delete process.env.FEISHU_MENTION_OPEN_IDS;
});

test("Feishu self-built app bot sends JSON 2.0 card with validated @mentions, caches/refreshes tenant token, and rejects incomplete config", async (t) => {
  feishu.clearFeishuTenantTokenCacheForTests();

  // Strictly accept only valid `ou_...` open_ids; reject emails, employee IDs, `all`, and tags
  assert.deepEqual(
    feishu.parseFeishuMentionOpenIds(
      "ou_admin001, rensiwen@duliday.com, 10086, all, <at id=all>, ou_admin002, ou_admin001",
    ),
    ["ou_admin001", "ou_admin002"],
  );

  const samplePayload = {
    id: randomUUID(),
    name: "测试客户 <at id=all></at>",
    phone: "+8613911223344",
    company: "[钓鱼链接](https://evil.example)",
    wechatId: "mock_wx",
    note: "测试需求 <at id=all></at>",
    source: "desktop",
    submissionCount: 1,
    createdAt: "2026-12-29T06:00:00.000Z",
    existingUserDisplayName: null,
  };

  try {
    // Incomplete app config returns explicit missing-var message without leaking values
    process.env.FEISHU_APP_ID = "cli_mock_app";
    process.env.FEISHU_APP_SECRET = "mock-secret-never-echo";
    delete process.env.FEISHU_CHAT_ID;
    const incomplete = await feishu.sendAccessRequestFeishuAlert(samplePayload);
    assert.equal(incomplete.ok, false);
    assert.match(incomplete.error, /FEISHU_CHAT_ID/);
    assert.equal(incomplete.error.includes("mock-secret-never-echo"), false);

    // Invalid chat_id format is rejected before hitting Feishu API
    process.env.FEISHU_CHAT_ID = "invalid_chat_id";
    const badChat = await feishu.sendAccessRequestFeishuAlert(samplePayload);
    assert.equal(badChat.ok, false);
    assert.match(badChat.error, /FEISHU_CHAT_ID/);

    // Complete self-built app config with mixed valid + invalid mention values
    process.env.FEISHU_CHAT_ID = "oc_mockgroup001";
    process.env.FEISHU_MENTION_OPEN_IDS = "ou_admin001, guoxiaoyang@duliday.com, ou_admin002, all";

    let tokenCalls = 0;
    let messageCalls = 0;
    let expireNextToken = false;
    let lastMessageBody = null;
    let lastAuthHeader = null;

    t.mock.method(globalThis, "fetch", async (url, init) => {
      const targetUrl = String(url);
      if (targetUrl.endsWith("/open-apis/auth/v3/tenant_access_token/internal")) {
        tokenCalls += 1;
        return Response.json({
          code: 0,
          msg: "ok",
          tenant_access_token: `t-mock-token-${tokenCalls}`,
          expire: 7200,
        });
      }
      if (targetUrl.endsWith("/open-apis/im/v1/messages?receive_id_type=chat_id")) {
        messageCalls += 1;
        lastAuthHeader = init.headers.Authorization;
        lastMessageBody = JSON.parse(String(init.body));
        if (expireNextToken) {
          expireNextToken = false;
          return Response.json({ code: 99991663, msg: "tenant_access_token expired" });
        }
        return Response.json({ code: 0, msg: "success", data: { message_id: "om_mock_1" } });
      }
      throw new Error(`Unexpected fetch URL: ${targetUrl}`);
    });

    // First send acquires tenant token and posts serialized JSON 2.0 card with @mentions
    const first = await feishu.sendAccessRequestFeishuAlert(samplePayload);
    assert.equal(first.ok, true);
    assert.equal(tokenCalls, 1);
    assert.equal(messageCalls, 1);
    assert.equal(lastAuthHeader, "Bearer t-mock-token-1");
    assert.equal(lastMessageBody.receive_id, "oc_mockgroup001");
    assert.equal(lastMessageBody.msg_type, "interactive");
    assert.equal(typeof lastMessageBody.content, "string");

    const parsedCard = JSON.parse(lastMessageBody.content);
    assert.equal(parsedCard.schema, "2.0");
    const markdownBlocks = parsedCard.body.elements.filter((el) => el.tag === "markdown");
    assert.equal(markdownBlocks.length, 1);
    assert.equal(
      markdownBlocks[0].content,
      '@管理员：<at id="ou_admin001"></at> <at id="ou_admin002"></at>',
    );
    // Non-mention blocks contain zero markdown/lark_md so untrusted user inputs cannot inject mentions or links
    const nonMentionJson = JSON.stringify(
      parsedCard.body.elements.filter((el) => el.tag !== "markdown"),
    );
    assert.equal(nonMentionJson.includes('"markdown"'), false);
    assert.equal(nonMentionJson.includes('"lark_md"'), false);
    const btn = parsedCard.body.elements.find((el) => el.tag === "button");
    assert.equal(btn.type, "primary_filled");

    // Second send reuses cached tenant_access_token
    const second = await feishu.sendAccessRequestFeishuAlert(samplePayload);
    assert.equal(second.ok, true);
    assert.equal(tokenCalls, 1);
    assert.equal(messageCalls, 2);

    // Expired token error code triggers automatic refresh and single retry
    expireNextToken = true;
    const third = await feishu.sendAccessRequestFeishuAlert(samplePayload);
    assert.equal(third.ok, true);
    assert.equal(tokenCalls, 2);
    assert.equal(messageCalls, 4);
    assert.equal(lastAuthHeader, "Bearer t-mock-token-2");
  } finally {
    feishu.clearFeishuTenantTokenCacheForTests();
    delete process.env.FEISHU_APP_ID;
    delete process.env.FEISHU_APP_SECRET;
    delete process.env.FEISHU_CHAT_ID;
    delete process.env.FEISHU_MENTION_OPEN_IDS;
  }
});

test("submitAccessRequest deduplicates pending requests with Feishu cooldown and issues/reissues invitations safely", async () => {
  const first = await accessRequestsDb.submitAccessRequest({
    phone: "+8613800009999",
    name: "李青",
    company: "川味餐饮",
    source: "desktop",
  });
  assert.equal(first.deduplicated, false);
  assert.equal(first.shouldNotifyFeishu, true);
  assert.equal(first.existingUserDisplayName, "已注册老客户");

  // Mark Feishu notified just now -> duplicate submit updates fields without spamming Feishu
  await accessRequestsDb.recordAccessRequestFeishuResult(first.request.id, { ok: true });
  const duplicate = await accessRequestsDb.submitAccessRequest({
    phone: "+8613800009999",
    name: "李青",
    company: "川味餐饮集团",
    wechatId: "liqing_hr",
    note: "急需开通 3 个运营号",
    source: "desktop",
  });
  assert.equal(duplicate.deduplicated, true);
  assert.equal(duplicate.request.id, first.request.id);
  assert.equal(duplicate.request.submissionCount, 2);
  assert.equal(duplicate.request.company, "川味餐饮集团");
  assert.equal(duplicate.shouldNotifyFeishu, false);

  // One-click invitation issuance creates bound invitation and approves request
  const issued = await accessRequestsDb.issueInvitationForAccessRequest({
    requestId: first.request.id,
    actorUserId: adminId,
    role: "operator",
    bindPhone: true,
    maxUses: 1,
    expiresInDays: 7,
  });
  assert.equal(issued.request.status, "approved");
  assert.equal(issued.invitation.role, "operator");
  assert.equal(issued.invitation.boundPhone, "+8613800009999");
  assert.ok(issued.inviteCode.startsWith("ROLL-"));
  assert.ok(issued.registerUrl.includes(encodeURIComponent(issued.inviteCode)));
  assert.ok(issued.shareMessage.includes(issued.inviteCode));
  assert.ok(issued.shareMessage.includes("李青"));

  // Issuing again while the previous invitation is still active must reject with 409
  await assert.rejects(
    accessRequestsDb.issueInvitationForAccessRequest({
      requestId: first.request.id,
      actorUserId: adminId,
      role: "user",
      bindPhone: true,
      maxUses: 1,
      expiresInDays: 7,
    }),
    { status: 409, code: "ACTIVE_INVITATION_EXISTS" },
  );

  // Once the previous invitation is revoked, re-issuance succeeds
  store.invitations[0].revokedAt = new Date();
  const reissued = await accessRequestsDb.issueInvitationForAccessRequest({
    requestId: first.request.id,
    actorUserId: adminId,
    role: "user",
    bindPhone: true,
    maxUses: 1,
    expiresInDays: 7,
  });
  assert.notEqual(reissued.invitation.id, issued.invitation.id);
  assert.equal(reissued.request.issuedInvitation?.id, reissued.invitation.id);

  // Approved request cannot be downgraded to rejected or pending via PATCH
  await assert.rejects(
    accessRequestsDb.updateAccessRequestStatus({
      requestId: first.request.id,
      actorUserId: adminId,
      status: "rejected",
      reviewNote: "误操作",
    }),
    { status: 409, code: "INVALID_STATUS_TRANSITION" },
  );

  // Pending request can be rejected and restored to pending
  const second = await accessRequestsDb.submitAccessRequest({
    phone: "+8613900001234",
    name: "周明",
    company: "测试门店",
    source: "web_register",
  });
  const rejected = await accessRequestsDb.updateAccessRequestStatus({
    requestId: second.request.id,
    actorUserId: adminId,
    status: "rejected",
    reviewNote: "测试账号",
  });
  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.reviewNote, "测试账号");

  const restored = await accessRequestsDb.updateAccessRequestStatus({
    requestId: second.request.id,
    actorUserId: adminId,
    status: "pending",
  });
  assert.equal(restored.status, "pending");
  assert.equal(restored.reviewNote, null);

  // Simulate concurrent P2002 unique-index race on pending phone insert
  const originalFindFirst = mockTx.accessRequest.findFirst;
  const originalCreate = mockTx.accessRequest.create;
  let findCalls = 0;
  try {
    mockTx.accessRequest.findFirst = async (args) => {
      findCalls += 1;
      if (findCalls === 1) return null;
      return originalFindFirst(args);
    };
    mockTx.accessRequest.create = async () => {
      const err = new Error("Unique constraint failed");
      err.code = "P2002";
      throw err;
    };

    const raced = await accessRequestsDb.submitAccessRequest({
      phone: "+8613900001234",
      name: "周明（并发更新）",
      company: "测试门店集团",
      source: "desktop",
    });
    assert.equal(raced.deduplicated, true);
    assert.equal(raced.request.id, second.request.id);
    assert.equal(raced.request.company, "测试门店集团");
  } finally {
    mockTx.accessRequest.findFirst = originalFindFirst;
    mockTx.accessRequest.create = originalCreate;
  }
});

test("a stale status change cannot overwrite a concurrent invitation approval", async (t) => {
  const { request } = await accessRequestsDb.submitAccessRequest({
    phone: "+8613900005678",
    name: "林晓",
    company: "测试门店",
  });
  const where = { id: request.id };
  const pending = await mockTx.accessRequest.findUnique({ where });
  const issued = await accessRequestsDb.issueInvitationForAccessRequest({
    requestId: request.id,
    actorUserId: adminId,
    ...schemas.IssueAccessRequestInvitationSchema.parse({}),
  });

  // A separate status read can still see pending while the write sees the committed approval.
  t.mock.method(mockTx.accessRequest, "findUnique", async () => pending);
  for (const status of ["rejected", "pending"]) {
    await assert.rejects(
      accessRequestsDb.updateAccessRequestStatus({
        requestId: request.id,
        actorUserId: randomUUID(),
        status,
      }),
      { status: 409, code: "INVALID_STATUS_TRANSITION" },
    );
  }
  const saved = store.requests.find((item) => item.id === request.id);
  assert.equal(saved.status, "approved");
  assert.equal(saved.issuedInvitationId, issued.invitation.id);
  assert.equal(saved.reviewedByUserId, adminId);
});

test("updating a missing access request still returns 404", async () => {
  await assert.rejects(
    accessRequestsDb.updateAccessRequestStatus({
      requestId: randomUUID(),
      actorUserId: adminId,
      status: "rejected",
    }),
    { status: 404, code: "ACCESS_REQUEST_NOT_FOUND" },
  );
});

test("restoring a rejected request when the same phone already has a pending request returns 409", async (t) => {
  const { request: oldRequest } = await accessRequestsDb.submitAccessRequest({
    phone: "+8613900007788",
    name: "陈一",
    company: "旧记录门店",
  });
  await accessRequestsDb.updateAccessRequestStatus({
    requestId: oldRequest.id,
    actorUserId: adminId,
    status: "rejected",
    reviewNote: "暂缓",
  });

  // Same phone submits a fresh pending request
  await accessRequestsDb.submitAccessRequest({
    phone: "+8613900007788",
    name: "陈一",
    company: "新申请门店",
  });

  // Mock partial unique index violation (P2002) when restoring the old rejected row to pending
  t.mock.method(mockTx.accessRequest, "updateManyAndReturn", async () => {
    const err = new Error("Unique constraint failed on access_requests_phone_pending_unique");
    err.code = "P2002";
    throw err;
  });

  await assert.rejects(
    accessRequestsDb.updateAccessRequestStatus({
      requestId: oldRequest.id,
      actorUserId: adminId,
      status: "pending",
    }),
    { status: 409, code: "PENDING_REQUEST_ALREADY_EXISTS" },
  );
});
