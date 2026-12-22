import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import {
  generateInviteCode,
  maskEmail,
  maskPhone,
  normalizeEmail,
  normalizePhone,
  parseLoginIdentifier,
} from "./identifier.ts";
import { isValidLoopbackRedirectUri, sanitizeReturnTo, verifyPkceS256 } from "./oauth.ts";

test("normalizes CN mobile and E.164 phone numbers consistently", () => {
  assert.equal(normalizePhone("138 0013-8000"), "+8613800138000");
  assert.equal(normalizePhone("8613800138000"), "+8613800138000");
  assert.equal(normalizePhone("+86 13800138000"), "+8613800138000");
  assert.equal(normalizePhone("+14155552671"), "+14155552671");
  assert.equal(normalizePhone("12345"), null);
  assert.equal(maskPhone("+8613800138000"), "138****8000");
});

test("normalizes and masks emails and detects login identifier type", () => {
  assert.equal(normalizeEmail("  Alice@Duliday.COM "), "alice@duliday.com");
  assert.equal(normalizeEmail("not-an-email"), null);
  assert.equal(maskEmail("alice@duliday.com"), "al***@duliday.com");
  assert.deepEqual(parseLoginIdentifier("13800138000"), {
    type: "phone",
    identifier: "+8613800138000",
  });
  assert.deepEqual(parseLoginIdentifier("Alice@Duliday.com"), {
    type: "email",
    identifier: "alice@duliday.com",
  });
});

test("enforces loopback-only redirect_uri and rejects open redirects", () => {
  assert.equal(isValidLoopbackRedirectUri("http://127.0.0.1:43210/auth/callback"), true);
  assert.equal(isValidLoopbackRedirectUri("http://[::1]:43210/auth/callback"), true);
  assert.equal(isValidLoopbackRedirectUri("https://127.0.0.1:43210/auth/callback"), false);
  assert.equal(isValidLoopbackRedirectUri("http://localhost:43210/auth/callback"), false);
  assert.equal(isValidLoopbackRedirectUri("http://evil.com:43210/auth/callback"), false);
  assert.equal(isValidLoopbackRedirectUri("http://127.0.0.1:43210/other"), false);
  assert.equal(isValidLoopbackRedirectUri("http://127.0.0.1/auth/callback"), false);
  assert.equal(isValidLoopbackRedirectUri("http://127.0.0.1:43210/auth/callback?x=1"), false);

  assert.equal(
    sanitizeReturnTo("/oauth/authorize?client_id=roll-cli"),
    "/oauth/authorize?client_id=roll-cli",
  );
  assert.equal(sanitizeReturnTo("https://evil.com"), "/operator");
  assert.equal(sanitizeReturnTo("//evil.com/path"), "/operator");
  assert.equal(sanitizeReturnTo("/\\evil.com"), "/operator");
});

test("verifies PKCE S256 strictly", () => {
  const verifier = "a".repeat(64);
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  assert.equal(verifyPkceS256(verifier, challenge), true);
  assert.equal(verifyPkceS256("b".repeat(64), challenge), false);
  assert.equal(verifyPkceS256("too-short", challenge), false);
});

test("generates formatted invitation codes", () => {
  const code = generateInviteCode();
  assert.match(code, /^ROLL-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
});
