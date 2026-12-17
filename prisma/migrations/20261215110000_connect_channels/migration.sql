CREATE TABLE icecream.connect_channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES icecream.partner_accounts(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('telegram','vk')),
  status text NOT NULL CHECK (status IN ('verifying','connected','error','reauth','disconnected')),
  external_id text NOT NULL,
  username text,
  settings jsonb NOT NULL DEFAULT '{}',
  credentials text,
  challenge text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(id,partner_id),
  UNIQUE(channel,external_id)
);
CREATE UNIQUE INDEX connect_channels_active ON icecream.connect_channels(partner_id,channel)
  WHERE status <> 'disconnected';
CREATE TABLE icecream.connect_channel_audit (
  channel_id uuid NOT NULL REFERENCES icecream.connect_channels(id) ON DELETE CASCADE,
  actor text NOT NULL,
  action text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
