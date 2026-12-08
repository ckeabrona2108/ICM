-- Partner subcabinet (stage 1): a label account that uploads its artists' releases for free and
-- leaves a fixed 10% of royalties (tier "label": 0%). Branded by a subdomain of icecreammusic.net.
-- A partner must get at least 5 releases accepted a calendar month: one month short is a warning,
-- two in a row switch partner mode off. Safe to run twice.

CREATE TABLE IF NOT EXISTS "icecream"."partner_accounts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  -- Subdomain: <slug>.icecreammusic.net
  "slug" VARCHAR(40) NOT NULL,
  "brand_name" VARCHAR(80) NOT NULL,
  "logo_url" TEXT,
  "accent_color" VARCHAR(9) NOT NULL DEFAULT '#7b3df5',
  "tagline" VARCHAR(160),
  "tier" VARCHAR(16) NOT NULL DEFAULT 'standard',
  -- active | disabled
  "status" VARCHAR(16) NOT NULL DEFAULT 'active',
  -- Month (YYYY-MM) the partner was last warned for missing the minimum; null when on track.
  "warned_month" VARCHAR(7),
  -- Last month (YYYY-MM) the monthly check has looked at, so a restart never checks twice.
  "checked_month" VARCHAR(7),
  "disabled_at" TIMESTAMPTZ(6),
  "disabled_reason" VARCHAR(40),
  "created_by" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_accounts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_accounts_user_fk" FOREIGN KEY ("user_id") REFERENCES "icecream"."user"("id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "partner_accounts_user_id_key" ON "icecream"."partner_accounts" ("user_id");
CREATE UNIQUE INDEX IF NOT EXISTS "partner_accounts_slug_key" ON "icecream"."partner_accounts" ("slug");
