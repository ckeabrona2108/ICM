-- Moderators: people invited by email who see only the moderation sections of the admin panel.
-- Safe to run twice. Until the table exists nobody is a moderator and everything else works as before.

CREATE TABLE IF NOT EXISTS "icecream"."moderator_access" (
  "user_id" UUID NOT NULL,
  "invited_by" UUID,
  "invited_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- Set when the person opened the emailed link and chose a password; no access before that.
  "activated_at" TIMESTAMPTZ(6),
  CONSTRAINT "moderator_access_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "moderator_access_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "icecream"."user"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
