-- Account-level privilege. Removing a name never releases an administrative block.
CREATE TABLE IF NOT EXISTS icecream.custom_imprints (
  user_id uuid PRIMARY KEY REFERENCES icecream."user"(id) ON DELETE CASCADE,
  active boolean NOT NULL,
  basis text NOT NULL,
  name varchar(80),
  status text NOT NULL DEFAULT 'UNSET' CHECK (status IN ('UNSET','PENDING','CHANGES','APPROVED','REJECTED','SUSPENDED')),
  reason text,
  revision integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'UNSET') = (name IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS custom_imprint_name_unique ON icecream.custom_imprints(lower(name))
  WHERE status IN ('APPROVED','SUSPENDED');
CREATE INDEX IF NOT EXISTS custom_imprint_queue ON icecream.custom_imprints(status,updated_at DESC);
CREATE TABLE IF NOT EXISTS icecream.imprint_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid REFERENCES icecream."user"(id) ON DELETE CASCADE,
  actor_id uuid,
  action text NOT NULL,
  name text,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS imprint_history ON icecream.imprint_audit(user_id,id DESC);
