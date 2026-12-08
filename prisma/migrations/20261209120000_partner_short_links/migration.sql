-- Short smart links of partner releases: <slug>.icecreammusic.net/<code>. One code per release, never
-- reused or changed, so links the label has shared keep working: the page carries the label's brand
-- while the partner cabinet is on and moves to the usual /l/<slug> page when it is off.
-- Safe to run twice.

CREATE TABLE IF NOT EXISTS "icecream"."partner_short_links" (
  "code" VARCHAR(12) NOT NULL,
  "release_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "partner_short_links_pkey" PRIMARY KEY ("code")
);

CREATE UNIQUE INDEX IF NOT EXISTS "partner_short_links_release_id_key" ON "icecream"."partner_short_links" ("release_id");
