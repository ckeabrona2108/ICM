-- Register of GUT codes (Zvonko's «ПО КОД»): one number per track.
-- No foreign keys on purpose: a number stays taken for a while after its release is deleted.
-- Safe to run twice. Until the table exists the site works as before and gives out no codes.

CREATE TABLE IF NOT EXISTS "icecream"."gut_codes" (
  "number" INTEGER NOT NULL,
  "code" VARCHAR(16) NOT NULL,
  "source" VARCHAR(16) NOT NULL,
  "status" VARCHAR(16) NOT NULL,
  "user_id" UUID,
  "release_id" UUID,
  "track_id" UUID,
  "transfer_id" UUID,
  "artist" TEXT,
  "release_title" TEXT,
  "track_title" TEXT,
  "isrc" VARCHAR(20),
  "upc" VARCHAR(40),
  "in_zvonko" BOOLEAN NOT NULL DEFAULT false,
  "free_at" TIMESTAMPTZ(6),
  "issue" TEXT,
  "note" TEXT,
  "history" JSONB NOT NULL DEFAULT '[]',
  "sheet_row" JSONB,
  "sheet_keep" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gut_codes_pkey" PRIMARY KEY ("number")
);
CREATE UNIQUE INDEX IF NOT EXISTS "gut_codes_code_key" ON "icecream"."gut_codes" ("code");
CREATE UNIQUE INDEX IF NOT EXISTS "gut_codes_track_id_key" ON "icecream"."gut_codes" ("track_id");
CREATE INDEX IF NOT EXISTS "gut_codes_release_id_idx" ON "icecream"."gut_codes" ("release_id");
CREATE INDEX IF NOT EXISTS "gut_codes_transfer_id_idx" ON "icecream"."gut_codes" ("transfer_id");
