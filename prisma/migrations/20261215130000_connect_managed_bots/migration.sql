-- «Создать бота студии»: a short-lived pairing between a partner and the Telegram account that
-- creates the partner's bot through the platform's manager bot (Telegram Managed Bots, Bot API 9.6).
-- Additive only: no existing table changes.
CREATE TABLE icecream.connect_bot_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES icecream.partner_accounts(id) ON DELETE CASCADE,
  hash char(64) NOT NULL UNIQUE,
  telegram_user_id bigint,
  channel_id uuid REFERENCES icecream.connect_channels(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX connect_bot_requests_user ON icecream.connect_bot_requests(telegram_user_id, created_at DESC)
  WHERE used_at IS NULL;
