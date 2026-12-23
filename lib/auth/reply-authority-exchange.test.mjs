import assert from "node:assert/strict";
import test from "node:test";

import {
  CreateReplyAuthorityGrantSchema,
  formatReplyAuthorityClientId,
  mergeEffectiveReplyAuthorityGrants,
  narrowReplyAuthorityGrant,
  REPLY_AUTHORITY_AUDIENCE,
  TokenExchangeBodySchema,
} from "./reply-authority-exchange.ts";

test("merges active reply authority grants, deduplicates entries, and excludes revoked grants", () => {
  const effective = mergeEffectiveReplyAuthorityGrants([
    {
      tenantIds: ["chengdu-liujie", "creator-yh"],
      scopes: ["reply-policy:read", "tenant-config:read"],
      revokedAt: null,
    },
    {
      tenantIds: ["creator-yh", "BP-1"],
      scopes: ["tenant-config:read", "reply-feedback:write"],
      revokedAt: null,
    },
    {
      tenantIds: ["revoked-tenant"],
      scopes: ["tenant-config:write"],
      revokedAt: new Date("2026-12-22T00:00:00.000Z"),
    },
  ]);

  assert.deepEqual(effective.tenantIds, ["BP-1", "chengdu-liujie", "creator-yh"]);
  assert.deepEqual(effective.scopes, [
    "reply-feedback:write",
    "reply-policy:read",
    "tenant-config:read",
  ]);
  assert.equal(
    formatReplyAuthorityClientId("a90a8ff7-f463-4629-8a65-ad97c4034313"),
    "roll-user:a90a8ff7-f463-4629-8a65-ad97c4034313",
  );
});

test("narrows requested tenantIds and scopes strictly and rejects out-of-scope requests", () => {
  const effective = {
    tenantIds: ["BP-1", "chengdu-liujie"],
    scopes: ["reply-policy:read", "tenant-config:read"],
  };

  assert.deepEqual(narrowReplyAuthorityGrant(effective, {}), {
    ok: true,
    tenantIds: ["BP-1", "chengdu-liujie"],
    scopes: ["reply-policy:read", "tenant-config:read"],
  });

  assert.deepEqual(
    narrowReplyAuthorityGrant(effective, {
      tenantIds: ["chengdu-liujie"],
      scopes: ["reply-policy:read"],
    }),
    {
      ok: true,
      tenantIds: ["chengdu-liujie"],
      scopes: ["reply-policy:read"],
    },
  );

  assert.deepEqual(narrowReplyAuthorityGrant(effective, { tenantIds: ["other-tenant"] }), {
    ok: false,
    code: "TENANT_NOT_GRANTED",
    disallowed: ["other-tenant"],
  });

  assert.deepEqual(narrowReplyAuthorityGrant(effective, { scopes: ["tenant-config:write"] }), {
    ok: false,
    code: "SCOPE_NOT_GRANTED",
    disallowed: ["tenant-config:write"],
  });
});

test("validates token exchange and grant creation schemas strictly", () => {
  const exchange = TokenExchangeBodySchema.parse({
    audience: REPLY_AUTHORITY_AUDIENCE,
    tenantIds: ["chengdu-liujie"],
  });
  assert.equal(exchange.audience, "reply-authority");

  assert.throws(() => TokenExchangeBodySchema.parse({ audience: "roll-account" }));
  assert.throws(() =>
    TokenExchangeBodySchema.parse({
      audience: "reply-authority",
      tenantIds: ["invalid tenant with spaces"],
    }),
  );

  const grant = CreateReplyAuthorityGrantSchema.parse({
    userId: "a90a8ff7-f463-4629-8a65-ad97c4034313",
    tenantIds: ["BP-1", "BP-1", "BP-2"],
    scopes: ["reply-policy:read", "reply-policy:read"],
    note: "  测试授权  ",
  });
  assert.deepEqual(grant.tenantIds, ["BP-1", "BP-2"]);
  assert.deepEqual(grant.scopes, ["reply-policy:read"]);
  assert.equal(grant.note, "测试授权");
});
