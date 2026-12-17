-- «Выпустить через студию»: the client asks the partner to release the approved track on the
-- partner's own label account. Additive only.
ALTER TABLE icecream.connect_orders
  ADD COLUMN studio_digest text UNIQUE,
  ADD COLUMN studio_requested_at timestamptz;
