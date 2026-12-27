-- One row per release a moderator accepted, for the moderators' monthly report. The title and the
-- payment are kept as they were then, so the report does not change when a release is edited or deleted.
-- Safe to run twice. Until the table exists approval works as before and nothing is counted.

CREATE TABLE IF NOT EXISTS "icecream"."moderation_shipments" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  -- No foreign keys on purpose: the row outlives a deleted release or account.
  "release_id" UUID NOT NULL,
  "moderator_id" UUID NOT NULL,
  "moderator_name" VARCHAR(160),
  "release_title" TEXT NOT NULL,
  "artist_name" TEXT,
  -- subscription | standalone_payment | partner_code | partner_account | free_first_release | referral_bonus; null when not recorded
  "payment_type" VARCHAR(32),
  -- The tariff or the partner code.
  "payment_detail" VARCHAR(120),
  -- An edit of a release that was accepted before: shown, but not counted as a release.
  "is_edit" BOOLEAN NOT NULL DEFAULT false,
  -- When it was taken to work; null when nobody pressed the button or the line was added later by hand.
  "claimed_at" TIMESTAMPTZ(6),
  "shipped_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "moderation_shipments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "moderation_shipments_moderator_id_shipped_at_idx" ON "icecream"."moderation_shipments" ("moderator_id", "shipped_at");
CREATE INDEX IF NOT EXISTS "moderation_shipments_shipped_at_idx" ON "icecream"."moderation_shipments" ("shipped_at");
