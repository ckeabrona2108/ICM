BEGIN;
CREATE TABLE icecream.connect_contacts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), partner_id uuid NOT NULL, channel_id uuid NOT NULL,
 peer text NOT NULL, sender text NOT NULL, name text NOT NULL, user_id uuid REFERENCES icecream."user"(id) ON DELETE SET NULL,
 active_order_id uuid, unread integer NOT NULL DEFAULT 0, archived boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), last_auto_at timestamptz,
 FOREIGN KEY(channel_id,partner_id) REFERENCES icecream.connect_channels(id,partner_id) ON DELETE CASCADE,
 UNIQUE(channel_id,peer,sender), UNIQUE(id,partner_id)
);
CREATE INDEX connect_contacts_latest ON icecream.connect_contacts(partner_id,updated_at DESC);
CREATE TABLE icecream.connect_orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), partner_id uuid NOT NULL, contact_id uuid NOT NULL,
 request_id uuid UNIQUE REFERENCES icecream.partner_requests(id) ON DELETE SET NULL,
 title text NOT NULL, description text NOT NULL DEFAULT '', service text NOT NULL DEFAULT '',
 price numeric(14,2), currency text NOT NULL DEFAULT 'RUB', deadline date,
 status text NOT NULL DEFAULT 'new' CHECK(status IN ('new','reviewing','negotiating','awaiting_sources','in_progress','in_review','changes_requested','ready','approved','completed','cancelled')),
 pending_material_id uuid, approval_hash text, approval_expires_at timestamptz,
 approved_at timestamptz, approved_material_id uuid,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(contact_id,partner_id) REFERENCES icecream.connect_contacts(id,partner_id) ON DELETE CASCADE,
 UNIQUE(id,contact_id), CHECK(status NOT IN ('approved','completed') OR (approved_material_id IS NOT NULL AND approved_at IS NOT NULL))
);
CREATE INDEX connect_orders_contact ON icecream.connect_orders(contact_id,updated_at DESC);
CREATE INDEX connect_orders_partner ON icecream.connect_orders(partner_id,status);
ALTER TABLE icecream.connect_contacts ADD FOREIGN KEY (active_order_id,id) REFERENCES icecream.connect_orders(id,contact_id) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE icecream.connect_materials (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES icecream.connect_orders(id) ON DELETE CASCADE,
 title text NOT NULL, category text NOT NULL, url text NOT NULL, author text NOT NULL,
 version int NOT NULL, comment text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(order_id,category,version), UNIQUE(id,order_id)
);
ALTER TABLE icecream.connect_orders ADD FOREIGN KEY (approved_material_id,id) REFERENCES icecream.connect_materials(id,order_id) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE icecream.connect_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contact_id uuid NOT NULL REFERENCES icecream.connect_contacts(id) ON DELETE CASCADE,
 order_id uuid, kind text NOT NULL CHECK(kind IN ('in','out','note','status')), body text NOT NULL,
 state text CHECK(state IN ('queued','sending','accepted','failed')), provider_id text, attachment jsonb, buttons jsonb,
 attempts int NOT NULL DEFAULT 0, next_at timestamptz DEFAULT now(), error_code text, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(order_id,contact_id) REFERENCES icecream.connect_orders(id,contact_id) ON DELETE CASCADE,
 CHECK(kind='out' OR (state IS NULL AND buttons IS NULL))
);
CREATE INDEX connect_chat ON icecream.connect_messages(contact_id,created_at DESC,id DESC);
CREATE INDEX connect_outbox ON icecream.connect_messages(next_at) WHERE state IN ('queued','sending');
CREATE UNIQUE INDEX connect_inbound ON icecream.connect_messages(contact_id,provider_id) WHERE kind='in';
CREATE TABLE icecream.connect_links (
 hash text PRIMARY KEY, channel_id uuid NOT NULL REFERENCES icecream.connect_channels(id) ON DELETE CASCADE,
 request_id uuid NOT NULL UNIQUE REFERENCES icecream.partner_requests(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL, used_at timestamptz
);
CREATE TABLE icecream.connect_receipts (
 channel_id uuid NOT NULL REFERENCES icecream.connect_channels(id) ON DELETE CASCADE,
 event_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(channel_id,event_id)
);
CREATE TABLE icecream.connect_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),partner_id uuid NOT NULL REFERENCES icecream.partner_accounts(id) ON DELETE CASCADE,
 kind text NOT NULL,entity_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX connect_audit ON icecream.connect_events(partner_id,created_at DESC);
COMMIT;
