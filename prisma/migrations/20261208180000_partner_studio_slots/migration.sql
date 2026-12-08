-- Studio booking for partners: the partner opens time windows, an artist books one on
-- <slug>.icecreammusic.net/studio, the partner confirms, cancels or marks the session in the cabinet.
-- The studio's name, background, price, discounts and contacts live in platform_settings
-- ("partner_studio:<partner id>"). Safe to run twice.

CREATE TABLE IF NOT EXISTS "icecream"."partner_studio_slots" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "partner_id" UUID NOT NULL,
  "starts_at" TIMESTAMPTZ(6) NOT NULL,
  "ends_at" TIMESTAMPTZ(6) NOT NULL,
  -- free | booked (waiting for the partner) | confirmed | done | no_show
  "status" VARCHAR(12) NOT NULL DEFAULT 'free',
  "artist_name" VARCHAR(80),
  "client_name" VARCHAR(80),
  "client_contact" VARCHAR(120),
  "client_comment" VARCHAR(500),
  -- services the artist ticked, one per line
  "client_services" VARCHAR(1000),
  "partner_note" VARCHAR(500),
  "booked_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_studio_slots_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_studio_slots_partner_fk" FOREIGN KEY ("partner_id")
    REFERENCES "icecream"."partner_accounts"("id") ON DELETE CASCADE
);

ALTER TABLE "icecream"."partner_studio_slots" ADD COLUMN IF NOT EXISTS "artist_name" VARCHAR(80);
ALTER TABLE "icecream"."partner_studio_slots" ADD COLUMN IF NOT EXISTS "client_services" VARCHAR(1000);
ALTER TABLE "icecream"."partner_studio_slots" ADD COLUMN IF NOT EXISTS "partner_note" VARCHAR(500);

CREATE INDEX IF NOT EXISTS "partner_studio_slots_partner_starts_idx"
  ON "icecream"."partner_studio_slots" ("partner_id", "starts_at");
