-- One disputed DSP day excludes all period variants, including future reimports.
CREATE TABLE IF NOT EXISTS icecream.legacy_catalog_exclusions (
  release_id uuid NOT NULL REFERENCES icecream.release(id) ON DELETE CASCADE,
  report_day date NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (release_id, report_day)
);
