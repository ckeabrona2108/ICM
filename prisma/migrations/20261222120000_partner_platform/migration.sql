-- Partner platform (API and White Label): the partner's own artists, who sign up on the partner's
-- address, sign the partner's contract and send releases through the partner; and API keys the
-- partner's site uses. Safe to run twice. Read paths tolerate the tables being absent.

CREATE TABLE IF NOT EXISTS "icecream"."partner_platform_members" (
  "user_id" UUID NOT NULL,
  "partner_id" UUID NOT NULL,
  -- Version of the partner's contract the artist signed; null until signed.
  "contract_version" VARCHAR(40),
  "contract_signed_at" TIMESTAMPTZ(6),
  -- Full name the artist typed as the signature.
  "signed_name" VARCHAR(160),
  "signed_ip" VARCHAR(64),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_platform_members_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "partner_platform_members_user_fk" FOREIGN KEY ("user_id") REFERENCES "icecream"."user"("id") ON DELETE CASCADE,
  CONSTRAINT "partner_platform_members_partner_fk" FOREIGN KEY ("partner_id") REFERENCES "icecream"."partner_accounts"("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "partner_platform_members_partner_idx" ON "icecream"."partner_platform_members" ("partner_id", "created_at");

CREATE TABLE IF NOT EXISTS "icecream"."partner_api_keys" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "partner_id" UUID NOT NULL,
  "name" VARCHAR(80) NOT NULL,
  -- live | test (test keys never change anything)
  "mode" VARCHAR(8) NOT NULL DEFAULT 'live',
  -- First characters of the key, shown in the cabinet to tell keys apart.
  "key_prefix" VARCHAR(24) NOT NULL,
  -- sha256 of the whole key; the key itself is shown once and never stored.
  "key_hash" CHAR(64) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_used_at" TIMESTAMPTZ(6),
  "revoked_at" TIMESTAMPTZ(6),
  CONSTRAINT "partner_api_keys_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_api_keys_partner_fk" FOREIGN KEY ("partner_id") REFERENCES "icecream"."partner_accounts"("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "partner_api_keys_hash_uniq" ON "icecream"."partner_api_keys" ("key_hash");
CREATE INDEX IF NOT EXISTS "partner_api_keys_partner_idx" ON "icecream"."partner_api_keys" ("partner_id");
