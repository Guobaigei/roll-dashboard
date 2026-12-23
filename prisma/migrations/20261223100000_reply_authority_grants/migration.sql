-- Roll Phase 3: Per-user Reply Authority grants for short-lived Ed25519 JWT exchange
-- Forward-compatible additive migration (does not modify existing tables).

CREATE TABLE IF NOT EXISTS "user_reply_authority_grants" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "tenant_ids" TEXT[] NOT NULL,
  "scopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "note" TEXT,
  "granted_by_user_id" UUID,
  "revoked_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_reply_authority_grants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "user_reply_authority_grants_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "roll_users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "user_reply_authority_grants_granted_by_user_id_fkey"
    FOREIGN KEY ("granted_by_user_id") REFERENCES "roll_users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "user_reply_authority_grants_user_revoked_idx"
  ON "user_reply_authority_grants"("user_id", "revoked_at");
