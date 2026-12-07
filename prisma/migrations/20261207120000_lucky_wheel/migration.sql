-- New Year lucky wheel: one free spin a day during the campaign and a ladder of guaranteed
-- prizes for the number of days played (not in a row). Safe to run twice.

CREATE TABLE IF NOT EXISTS "icecream"."lucky_wheel_settings" (
  "id" INTEGER NOT NULL DEFAULT 1,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "starts_on" DATE NOT NULL DEFAULT '2026-12-10',
  "ends_on" DATE NOT NULL DEFAULT '2026-12-25',
  "prizes_expire_on" DATE NOT NULL DEFAULT '2027-01-31',
  -- AI tokens the whole campaign may give away (spins and ladder together).
  "token_budget" INTEGER NOT NULL DEFAULT 30000,
  -- How many of each limited prize the whole campaign gives away: {"release": 5, "cartoon": 2, ...}.
  -- Missing keys fall back to the defaults in the code.
  "prize_limits" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "lucky_wheel_settings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "lucky_wheel_settings_single_row" CHECK ("id" = 1)
);
INSERT INTO "icecream"."lucky_wheel_settings" ("id") VALUES (1) ON CONFLICT DO NOTHING;

-- One row per artist and Moscow day.
CREATE TABLE IF NOT EXISTS "icecream"."lucky_wheel_spins" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "day" DATE NOT NULL,
  "kind" VARCHAR(16) NOT NULL,
  "prize" VARCHAR(32) NOT NULL,
  "tokens" INTEGER NOT NULL DEFAULT 0,
  "partner_code_id" UUID,
  -- A plan month: when the artist switched it on. A cartoon: when our team marked it done.
  "done_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "lucky_wheel_spins_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "lucky_wheel_spins_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "icecream"."user"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "lucky_wheel_spins_user_day_key" ON "icecream"."lucky_wheel_spins"("user_id", "day");
CREATE INDEX IF NOT EXISTS "lucky_wheel_spins_prize_idx" ON "icecream"."lucky_wheel_spins"("prize");

-- A guaranteed prize for N days played, taken by a button.
CREATE TABLE IF NOT EXISTS "icecream"."lucky_wheel_ladder" (
  "user_id" UUID NOT NULL,
  "step" INTEGER NOT NULL,
  "prize" VARCHAR(32) NOT NULL,
  "tokens" INTEGER NOT NULL DEFAULT 0,
  "partner_code_id" UUID,
  -- A plan month: when the artist switched it on.
  "done_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "lucky_wheel_ladder_pkey" PRIMARY KEY ("user_id", "step"),
  CONSTRAINT "lucky_wheel_ladder_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "icecream"."user"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

-- Daily reminder state: turned off by the artist, last day sent.
CREATE TABLE IF NOT EXISTS "icecream"."lucky_wheel_reminders" (
  "user_id" UUID NOT NULL,
  "off" BOOLEAN NOT NULL DEFAULT false,
  "last_sent_day" DATE,
  CONSTRAINT "lucky_wheel_reminders_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "lucky_wheel_reminders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "icecream"."user"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
