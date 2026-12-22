-- Unified person-rooted identity schema for Roll Auth Control Plane (Phase 1).
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS "roll_users" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "display_name" text NOT NULL,
  "status" text NOT NULL DEFAULT 'active' CHECK ("status" IN ('active', 'disabled')),
  "role" text NOT NULL DEFAULT 'user' CHECK ("role" IN ('user', 'operator', 'admin')),
  "password_hash" text,
  "created_at" timestamptz(6) NOT NULL DEFAULT now(),
  "updated_at" timestamptz(6) NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "user_identities" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "roll_users"("id") ON DELETE CASCADE,
  "type" text NOT NULL CHECK ("type" IN ('phone', 'email', 'legacy_supabase')),
  "identifier" text NOT NULL,
  "verified_at" timestamptz(6),
  "is_primary" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz(6) NOT NULL DEFAULT now(),
  "updated_at" timestamptz(6) NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "user_identities_type_identifier_unique"
  ON "user_identities" ("type", "identifier");

CREATE INDEX IF NOT EXISTS "user_identities_user_id_idx"
  ON "user_identities" ("user_id");

CREATE TABLE IF NOT EXISTS "user_recruiter_bindings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "roll_users"("id") ON DELETE CASCADE,
  "platform" text NOT NULL DEFAULT 'zhipin',
  "username" text NOT NULL,
  "is_primary" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz(6) NOT NULL DEFAULT now(),
  "updated_at" timestamptz(6) NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "user_recruiter_bindings_platform_username_unique"
  ON "user_recruiter_bindings" ("platform", "username");

CREATE INDEX IF NOT EXISTS "user_recruiter_bindings_user_id_idx"
  ON "user_recruiter_bindings" ("user_id");

-- Migrate any existing rows from legacy operator_users into roll_users + identities + bindings.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'operator_users'
  ) THEN
    INSERT INTO "roll_users" ("id", "display_name", "status", "role", "password_hash", "created_at", "updated_at")
    SELECT
      "id",
      COALESCE(NULLIF(BTRIM("boss_username"), ''), "phone"),
      'active',
      'operator',
      "password_hash",
      "created_at",
      "updated_at"
    FROM "operator_users"
    ON CONFLICT ("id") DO NOTHING;

    INSERT INTO "user_identities" ("user_id", "type", "identifier", "is_primary", "created_at", "updated_at")
    SELECT
      "id",
      'phone',
      CASE
        WHEN REGEXP_REPLACE("phone", '[\s\-()]', '', 'g') ~ '^1[3-9][0-9]{9}$'
          THEN '+86' || REGEXP_REPLACE("phone", '[\s\-()]', '', 'g')
        WHEN REGEXP_REPLACE("phone", '[\s\-()]', '', 'g') ~ '^861[3-9][0-9]{9}$'
          THEN '+' || REGEXP_REPLACE("phone", '[\s\-()]', '', 'g')
        ELSE REGEXP_REPLACE("phone", '[\s\-()]', '', 'g')
      END,
      true,
      "created_at",
      "updated_at"
    FROM "operator_users"
    WHERE NULLIF(BTRIM("phone"), '') IS NOT NULL
    ON CONFLICT ("type", "identifier") DO NOTHING;

    INSERT INTO "user_recruiter_bindings" ("user_id", "platform", "username", "is_primary", "created_at", "updated_at")
    SELECT
      "id",
      COALESCE(NULLIF(BTRIM("boss_platform"), ''), 'zhipin'),
      BTRIM("boss_username"),
      true,
      "created_at",
      "updated_at"
    FROM "operator_users"
    WHERE NULLIF(BTRIM("boss_username"), '') IS NOT NULL
    ON CONFLICT ("platform", "username") DO NOTHING;

    ALTER TABLE "operator_user_tokens"
      DROP CONSTRAINT IF EXISTS "operator_user_tokens_user_id_fkey";

    ALTER TABLE "operator_user_tokens"
      ADD CONSTRAINT "operator_user_tokens_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "roll_users"("id") ON DELETE CASCADE;

    DROP TABLE "operator_users";
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "invitations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "code_hash" text NOT NULL UNIQUE,
  "code_prefix" text NOT NULL,
  "role" text NOT NULL DEFAULT 'user' CHECK ("role" IN ('user', 'operator', 'admin')),
  "bound_phone" text,
  "bound_email" text,
  "note" text,
  "max_uses" integer NOT NULL DEFAULT 1 CHECK ("max_uses" >= 1),
  "used_count" integer NOT NULL DEFAULT 0 CHECK ("used_count" >= 0),
  "expires_at" timestamptz(6) NOT NULL,
  "revoked_at" timestamptz(6),
  "created_by_user_id" uuid REFERENCES "roll_users"("id") ON DELETE SET NULL,
  "created_at" timestamptz(6) NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "invitations_created_by_user_id_idx"
  ON "invitations" ("created_by_user_id");

CREATE TABLE IF NOT EXISTS "auth_sessions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "roll_users"("id") ON DELETE CASCADE,
  "family_id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "client_type" text NOT NULL CHECK ("client_type" IN ('web', 'desktop', 'cli')),
  "client_id" text NOT NULL,
  "device_name" text,
  "refresh_token_hash" text UNIQUE,
  "replaced_by_session_id" uuid,
  "last_used_at" timestamptz(6) NOT NULL DEFAULT now(),
  "expires_at" timestamptz(6) NOT NULL,
  "revoked_at" timestamptz(6),
  "created_at" timestamptz(6) NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "auth_sessions_user_id_idx"
  ON "auth_sessions" ("user_id");

CREATE INDEX IF NOT EXISTS "auth_sessions_family_id_idx"
  ON "auth_sessions" ("family_id");

CREATE TABLE IF NOT EXISTS "oauth_authorization_codes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "code_hash" text NOT NULL UNIQUE,
  "user_id" uuid NOT NULL REFERENCES "roll_users"("id") ON DELETE CASCADE,
  "client_id" text NOT NULL,
  "redirect_uri" text NOT NULL,
  "code_challenge" text NOT NULL,
  "scope" text NOT NULL DEFAULT 'openid profile offline_access',
  "device_name" text,
  "expires_at" timestamptz(6) NOT NULL,
  "consumed_at" timestamptz(6),
  "created_at" timestamptz(6) NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "oauth_authorization_codes_user_id_idx"
  ON "oauth_authorization_codes" ("user_id");

CREATE TABLE IF NOT EXISTS "verification_codes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "channel" text NOT NULL CHECK ("channel" IN ('sms', 'email')),
  "target" text NOT NULL,
  "purpose" text NOT NULL CHECK ("purpose" IN ('login', 'bind_phone', 'bind_email', 'reset_password')),
  "code_hash" text NOT NULL,
  "attempts" integer NOT NULL DEFAULT 0,
  "max_attempts" integer NOT NULL DEFAULT 5,
  "expires_at" timestamptz(6) NOT NULL,
  "consumed_at" timestamptz(6),
  "created_at" timestamptz(6) NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "verification_codes_channel_target_purpose_idx"
  ON "verification_codes" ("channel", "target", "purpose");

CREATE TABLE IF NOT EXISTS "password_setup_tokens" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "token_hash" text NOT NULL UNIQUE,
  "user_id" uuid NOT NULL REFERENCES "roll_users"("id") ON DELETE CASCADE,
  "purpose" text NOT NULL DEFAULT 'migration_setup' CHECK ("purpose" IN ('migration_setup', 'admin_reset')),
  "expires_at" timestamptz(6) NOT NULL,
  "consumed_at" timestamptz(6),
  "created_at" timestamptz(6) NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "password_setup_tokens_user_id_idx"
  ON "password_setup_tokens" ("user_id");
