-- Roll Phase 2: User-owned Companion Relay workspace bindings
-- Forward-compatible additive migration (does not modify existing tables).

CREATE TABLE IF NOT EXISTS "user_companion_workspaces" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "workspace_id" UUID NOT NULL,
  "device_id" UUID,
  "relay_subject" TEXT NOT NULL,
  "device_name" TEXT NOT NULL DEFAULT '',
  "workspace_path" TEXT,
  "platform" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "code_expires_at" TIMESTAMPTZ(6),
  "enrolled_at" TIMESTAMPTZ(6),
  "revoked_at" TIMESTAMPTZ(6),
  "last_synced_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_companion_workspaces_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "user_companion_workspaces_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "roll_users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "user_companion_workspaces_workspace_id_key"
  ON "user_companion_workspaces"("workspace_id");

CREATE INDEX IF NOT EXISTS "user_companion_workspaces_user_status_idx"
  ON "user_companion_workspaces"("user_id", "status");

CREATE INDEX IF NOT EXISTS "user_companion_workspaces_user_created_idx"
  ON "user_companion_workspaces"("user_id", "created_at");
