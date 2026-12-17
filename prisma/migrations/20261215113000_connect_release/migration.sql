ALTER TABLE icecream.connect_orders
  ADD COLUMN release_id uuid UNIQUE REFERENCES icecream.release(id) ON DELETE SET NULL,
  ADD COLUMN invite_digest text UNIQUE,
  ADD COLUMN invite_expires_at timestamptz,
  ADD COLUMN invite_material_id uuid,
  ADD COLUMN release_user_id uuid REFERENCES icecream."user"(id) ON DELETE SET NULL;

-- The invitation authorizes a challenge only. A matching private message proves ownership.
CREATE TABLE icecream.connect_release_claims (
  order_id uuid NOT NULL REFERENCES icecream.connect_orders(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES icecream."user"(id) ON DELETE CASCADE,
  invite_digest text NOT NULL,
  code_digest text UNIQUE,
  expires_at timestamptz,
  signup boolean NOT NULL DEFAULT false,
  PRIMARY KEY (order_id, user_id)
);
