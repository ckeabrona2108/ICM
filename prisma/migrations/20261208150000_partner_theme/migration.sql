-- Partner cabinet look and code:
--   theme        'dark' (default) or 'light';
--   release_code the code on every partner release, NULL = the slug in capitals;
--   cover_url    darkened picture behind the cabinet page headers.
ALTER TABLE icecream.partner_accounts
  ADD COLUMN IF NOT EXISTS theme varchar(8) NOT NULL DEFAULT 'dark',
  ADD COLUMN IF NOT EXISTS release_code varchar(20),
  ADD COLUMN IF NOT EXISTS cover_url text;
