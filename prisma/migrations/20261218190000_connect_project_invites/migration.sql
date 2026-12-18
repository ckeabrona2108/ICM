-- A partner invites a client into a project with a link to their bot: the client opens it, the
-- project becomes an order in that chat. Only the digest of the one-time code is kept.
CREATE TABLE IF NOT EXISTS icecream.connect_invites (
  hash text PRIMARY KEY,
  partner_id uuid NOT NULL REFERENCES icecream.partner_accounts(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL REFERENCES icecream.connect_channels(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  deadline date,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  order_id uuid REFERENCES icecream.connect_orders(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS connect_invites_partner ON icecream.connect_invites(partner_id, created_at DESC);
