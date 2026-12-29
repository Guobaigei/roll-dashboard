-- Public access request intake for invite-only registration and Feishu notification
-- Forward-compatible additive migration (does not modify existing tables).

CREATE TABLE IF NOT EXISTS "access_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "phone" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "company" TEXT NOT NULL,
  "wechat_id" TEXT,
  "note" TEXT,
  "source" TEXT NOT NULL DEFAULT 'direct',
  "status" TEXT NOT NULL DEFAULT 'pending',
  "review_note" TEXT,
  "reviewed_at" TIMESTAMPTZ(6),
  "reviewed_by_user_id" UUID,
  "issued_invitation_id" UUID,
  "feishu_notified_at" TIMESTAMPTZ(6),
  "feishu_last_error" TEXT,
  "submission_count" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "access_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "access_requests_reviewed_by_user_id_fkey"
    FOREIGN KEY ("reviewed_by_user_id") REFERENCES "roll_users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "access_requests_issued_invitation_id_fkey"
    FOREIGN KEY ("issued_invitation_id") REFERENCES "invitations"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "access_requests_status_created_idx"
  ON "access_requests"("status", "created_at");

CREATE INDEX IF NOT EXISTS "access_requests_phone_status_idx"
  ON "access_requests"("phone", "status");

CREATE UNIQUE INDEX IF NOT EXISTS "access_requests_phone_pending_unique"
  ON "access_requests"("phone")
  WHERE "status" = 'pending';
