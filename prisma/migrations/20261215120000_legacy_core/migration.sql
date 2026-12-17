-- ICECREAMMUSIC LEGACY: achievements, XP and career levels for artists and partners.
-- Additive only (new tables, no change to existing ones). Safe to run twice.
-- owner_type: ARTIST (owner_id = user.id) | PARTNER (owner_id = partner_accounts.id).
-- No foreign keys to partner_accounts so the migration does not depend on deploy order; rows of a
-- deleted user are removed by the user FK where the owner is a user, and by the account-deletion rules.

-- Career profile per owner: cached XP total and level, preferences (privacy, featured, animation).
CREATE TABLE IF NOT EXISTS "icecream"."legacy_profiles" (
  "owner_type" VARCHAR(8) NOT NULL,
  "owner_id" UUID NOT NULL,
  "xp_total" INTEGER NOT NULL DEFAULT 0,
  "level" INTEGER NOT NULL DEFAULT 1,
  "level_reached_at" TIMESTAMPTZ(6),
  "preferences" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "last_seen_at" TIMESTAMPTZ(6),
  "last_synced_at" TIMESTAMPTZ(6),
  "first_synced_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "legacy_profiles_pkey" PRIMARY KEY ("owner_type", "owner_id"),
  CONSTRAINT "legacy_profiles_owner_type_check" CHECK ("owner_type" IN ('ARTIST', 'PARTNER')),
  CONSTRAINT "legacy_profiles_xp_check" CHECK ("xp_total" >= 0)
);
CREATE INDEX IF NOT EXISTS "legacy_profiles_synced_idx" ON "icecream"."legacy_profiles" ("owner_type", "last_synced_at");

-- One row per owner and achievement, ever. Revocation keeps the row (revoked_at) for history.
-- achieved_at: real date from the source when known; discovered_at: when Legacy found it.
CREATE TABLE IF NOT EXISTS "icecream"."legacy_unlocks" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "owner_type" VARCHAR(8) NOT NULL,
  "owner_id" UUID NOT NULL,
  "achievement_id" VARCHAR(8) NOT NULL,
  "rule_version" INTEGER NOT NULL DEFAULT 1,
  "xp" INTEGER NOT NULL,
  "achieved_at" TIMESTAMPTZ(6),
  "discovered_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "source" VARCHAR(12) NOT NULL,
  "grants" INTEGER NOT NULL DEFAULT 1,
  "revoked_at" TIMESTAMPTZ(6),
  "revoked_reason" TEXT,
  CONSTRAINT "legacy_unlocks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "legacy_unlocks_owner_type_check" CHECK ("owner_type" IN ('ARTIST', 'PARTNER'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "legacy_unlocks_owner_achievement_key" ON "icecream"."legacy_unlocks" ("owner_type", "owner_id", "achievement_id");
CREATE INDEX IF NOT EXISTS "legacy_unlocks_achievement_idx" ON "icecream"."legacy_unlocks" ("achievement_id") WHERE "revoked_at" IS NULL;
CREATE INDEX IF NOT EXISTS "legacy_unlocks_recent_idx" ON "icecream"."legacy_unlocks" ("owner_type", "owner_id", "discovered_at" DESC);

-- Immutable XP journal. Corrections are compensating rows; UPDATE and DELETE are refused by a trigger.
CREATE TABLE IF NOT EXISTS "icecream"."legacy_xp_ledger" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "owner_type" VARCHAR(8) NOT NULL,
  "owner_id" UUID NOT NULL,
  "delta" INTEGER NOT NULL,
  "reason" VARCHAR(16) NOT NULL,
  "achievement_id" VARCHAR(8),
  "idempotency_key" VARCHAR(200) NOT NULL,
  "admin_id" UUID,
  "note" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "legacy_xp_ledger_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "legacy_xp_ledger_reason_check" CHECK ("reason" IN ('unlock', 'revoke', 'regrant', 'adjust'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "legacy_xp_ledger_idempotency_key" ON "icecream"."legacy_xp_ledger" ("idempotency_key");
CREATE INDEX IF NOT EXISTS "legacy_xp_ledger_owner_idx" ON "icecream"."legacy_xp_ledger" ("owner_type", "owner_id", "created_at" DESC);

CREATE OR REPLACE FUNCTION "icecream"."legacy_xp_ledger_immutable"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'legacy_xp_ledger is append-only: add a compensating row instead';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS "legacy_xp_ledger_no_change" ON "icecream"."legacy_xp_ledger";
CREATE TRIGGER "legacy_xp_ledger_no_change" BEFORE UPDATE OR DELETE ON "icecream"."legacy_xp_ledger"
  FOR EACH ROW WHEN (current_setting('icecream.legacy_allow_purge', true) IS DISTINCT FROM 'on')
  EXECUTE FUNCTION "icecream"."legacy_xp_ledger_immutable"();

CREATE TABLE IF NOT EXISTS "icecream"."legacy_level_history" (
  "owner_type" VARCHAR(8) NOT NULL,
  "owner_id" UUID NOT NULL,
  "level" INTEGER NOT NULL,
  "xp_at" INTEGER NOT NULL,
  "reached_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "historical" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "legacy_level_history_pkey" PRIMARY KEY ("owner_type", "owner_id", "level")
);

-- Events Legacy records itself (forward only): release check passed, easter egg, return after absence.
CREATE TABLE IF NOT EXISTS "icecream"."legacy_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "owner_type" VARCHAR(8) NOT NULL,
  "owner_id" UUID NOT NULL,
  "event_key" VARCHAR(40) NOT NULL,
  "dedup_key" VARCHAR(200) NOT NULL,
  "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "legacy_events_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "legacy_events_dedup_key" ON "icecream"."legacy_events" ("dedup_key");
CREATE INDEX IF NOT EXISTS "legacy_events_owner_idx" ON "icecream"."legacy_events" ("owner_type", "owner_id", "event_key");

-- Last computed progress (metric values only) so opening the page never recomputes everything.
CREATE TABLE IF NOT EXISTS "icecream"."legacy_progress" (
  "owner_type" VARCHAR(8) NOT NULL,
  "owner_id" UUID NOT NULL,
  "metrics" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "records" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "computed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "legacy_progress_pkey" PRIMARY KEY ("owner_type", "owner_id")
);

-- Admin edits of catalog rows (text, rarity, XP for future unlocks, secret flag, on/off). Never code.
CREATE TABLE IF NOT EXISTS "icecream"."legacy_definition_overrides" (
  "achievement_id" VARCHAR(8) NOT NULL,
  "enabled" BOOLEAN,
  "title" VARCHAR(120),
  "description" VARCHAR(400),
  "unlocked_description" VARCHAR(400),
  "rarity" VARCHAR(12),
  "xp" INTEGER,
  "secret" BOOLEAN,
  "updated_by" UUID,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "legacy_definition_overrides_pkey" PRIMARY KEY ("achievement_id"),
  CONSTRAINT "legacy_definition_overrides_xp_check" CHECK ("xp" IS NULL OR ("xp" >= 0 AND "xp" <= 100000))
);

-- Level rewards: settings per reward (material ones off by default) and grants per owner.
CREATE TABLE IF NOT EXISTS "icecream"."legacy_reward_settings" (
  "reward_key" VARCHAR(40) NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "terms" TEXT,
  "limit_total" INTEGER,
  "updated_by" UUID,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "legacy_reward_settings_pkey" PRIMARY KEY ("reward_key")
);
CREATE TABLE IF NOT EXISTS "icecream"."legacy_reward_grants" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "owner_type" VARCHAR(8) NOT NULL,
  "owner_id" UUID NOT NULL,
  "reward_key" VARCHAR(40) NOT NULL,
  "status" VARCHAR(16) NOT NULL,
  "admin_id" UUID,
  "note" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "legacy_reward_grants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "legacy_reward_grants_status_check" CHECK ("status" IN ('granted', 'revoked'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "legacy_reward_grants_owner_key" ON "icecream"."legacy_reward_grants" ("owner_type", "owner_id", "reward_key");

-- Unlock / level / summary notifications: shown once in the cabinet, sent once to Telegram.
CREATE TABLE IF NOT EXISTS "icecream"."legacy_notifications" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "owner_type" VARCHAR(8) NOT NULL,
  "owner_id" UUID NOT NULL,
  "kind" VARCHAR(12) NOT NULL,
  "priority" INTEGER NOT NULL DEFAULT 0,
  "payload" JSONB NOT NULL,
  "dedup_key" VARCHAR(400) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "seen_at" TIMESTAMPTZ(6),
  "telegram_state" VARCHAR(12) NOT NULL DEFAULT 'pending',
  CONSTRAINT "legacy_notifications_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "legacy_notifications_dedup_key" ON "icecream"."legacy_notifications" ("dedup_key");
CREATE INDEX IF NOT EXISTS "legacy_notifications_unseen_idx" ON "icecream"."legacy_notifications" ("owner_type", "owner_id") WHERE "seen_at" IS NULL;
CREATE INDEX IF NOT EXISTS "legacy_notifications_telegram_idx" ON "icecream"."legacy_notifications" ("telegram_state", "created_at");

-- Every manual grant, revoke, XP correction and catalog edit.
CREATE TABLE IF NOT EXISTS "icecream"."legacy_admin_audit" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "admin_id" UUID NOT NULL,
  "action" VARCHAR(32) NOT NULL,
  "owner_type" VARCHAR(8),
  "owner_id" UUID,
  "achievement_id" VARCHAR(8),
  "reason" TEXT NOT NULL,
  "before" JSONB,
  "after" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "legacy_admin_audit_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "legacy_admin_audit_created_idx" ON "icecream"."legacy_admin_audit" ("created_at" DESC);
CREATE INDEX IF NOT EXISTS "legacy_admin_audit_owner_idx" ON "icecream"."legacy_admin_audit" ("owner_type", "owner_id", "created_at" DESC);

-- Historical backfill runs: resumable by cursor, with a report of what was (or would be) granted.
CREATE TABLE IF NOT EXISTS "icecream"."legacy_backfill_jobs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "scope" VARCHAR(16) NOT NULL,
  "dry_run" BOOLEAN NOT NULL,
  "status" VARCHAR(12) NOT NULL DEFAULT 'running',
  "cursor" TEXT,
  "processed" INTEGER NOT NULL DEFAULT 0,
  "failed" INTEGER NOT NULL DEFAULT 0,
  "report" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finished_at" TIMESTAMPTZ(6),
  CONSTRAINT "legacy_backfill_jobs_pkey" PRIMARY KEY ("id")
);

-- Public passport links: created only by the owner, revocable; `fields` lists what is shown.
CREATE TABLE IF NOT EXISTS "icecream"."legacy_public_links" (
  "token" VARCHAR(32) NOT NULL,
  "owner_type" VARCHAR(8) NOT NULL,
  "owner_id" UUID NOT NULL,
  "fields" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revoked_at" TIMESTAMPTZ(6),
  CONSTRAINT "legacy_public_links_pkey" PRIMARY KEY ("token")
);
CREATE INDEX IF NOT EXISTS "legacy_public_links_owner_idx" ON "icecream"."legacy_public_links" ("owner_type", "owner_id");

-- Account deletion: the existing rule is a cascade from "user" (and from partner_accounts). Legacy has no
-- FK on owner_id (two owner kinds), so the same cascade is done by triggers, including the XP journal.
CREATE OR REPLACE FUNCTION "icecream"."legacy_purge_owner"() RETURNS trigger AS $$
DECLARE
  purge_owner_type TEXT := TG_ARGV[0];
BEGIN
  PERFORM set_config('icecream.legacy_allow_purge', 'on', true);
  DELETE FROM "icecream"."legacy_xp_ledger" WHERE owner_type = purge_owner_type AND owner_id = OLD.id;
  DELETE FROM "icecream"."legacy_unlocks" WHERE owner_type = purge_owner_type AND owner_id = OLD.id;
  DELETE FROM "icecream"."legacy_level_history" WHERE owner_type = purge_owner_type AND owner_id = OLD.id;
  DELETE FROM "icecream"."legacy_events" WHERE owner_type = purge_owner_type AND owner_id = OLD.id;
  DELETE FROM "icecream"."legacy_progress" WHERE owner_type = purge_owner_type AND owner_id = OLD.id;
  DELETE FROM "icecream"."legacy_reward_grants" WHERE owner_type = purge_owner_type AND owner_id = OLD.id;
  DELETE FROM "icecream"."legacy_notifications" WHERE owner_type = purge_owner_type AND owner_id = OLD.id;
  DELETE FROM "icecream"."legacy_public_links" WHERE owner_type = purge_owner_type AND owner_id = OLD.id;
  DELETE FROM "icecream"."legacy_profiles" WHERE owner_type = purge_owner_type AND owner_id = OLD.id;
  PERFORM set_config('icecream.legacy_allow_purge', 'off', true);
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "legacy_purge_artist" ON "icecream"."user";
CREATE TRIGGER "legacy_purge_artist" AFTER DELETE ON "icecream"."user"
  FOR EACH ROW EXECUTE FUNCTION "icecream"."legacy_purge_owner"('ARTIST');

DO $$
BEGIN
  IF to_regclass('icecream.partner_accounts') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS "legacy_purge_partner" ON "icecream"."partner_accounts";
    CREATE TRIGGER "legacy_purge_partner" AFTER DELETE ON "icecream"."partner_accounts"
      FOR EACH ROW EXECUTE FUNCTION "icecream"."legacy_purge_owner"('PARTNER');
  END IF;
END $$;
