-- Analytics by track (ISRC) and by listener (age, gender, device, OS) from the distributor's export.
-- Additive; safe to run twice.

CREATE TABLE IF NOT EXISTS "icecream"."analytics_track_snapshots" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "release_id" UUID NOT NULL,
  "track_id" UUID,
  "isrc" VARCHAR(16) NOT NULL,
  "track_name" TEXT,
  "report_date" TIMESTAMP(3) NOT NULL,
  "period_days" INTEGER NOT NULL DEFAULT 30,
  "platform" VARCHAR(64) NOT NULL,
  "streams" INTEGER NOT NULL,
  "pay_streams" INTEGER NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "analytics_track_snapshots_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "analytics_track_snapshots_release_id_fkey" FOREIGN KEY ("release_id") REFERENCES "icecream"."release"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "analytics_track_snapshots_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "icecream"."track"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "analytics_track_snapshots_release_date_idx" ON "icecream"."analytics_track_snapshots"("release_id", "report_date");
CREATE INDEX IF NOT EXISTS "analytics_track_snapshots_user_date_idx" ON "icecream"."analytics_track_snapshots"("user_id", "report_date");
CREATE INDEX IF NOT EXISTS "analytics_track_snapshots_report_date_idx" ON "icecream"."analytics_track_snapshots"("report_date");

CREATE TABLE IF NOT EXISTS "icecream"."analytics_audience_snapshots" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "release_id" UUID NOT NULL,
  "report_date" TIMESTAMP(3) NOT NULL,
  "period_days" INTEGER NOT NULL DEFAULT 30,
  "dimension" VARCHAR(16) NOT NULL,
  "value" VARCHAR(64) NOT NULL,
  "streams" INTEGER NOT NULL,
  "pay_streams" INTEGER NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "analytics_audience_snapshots_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "analytics_audience_snapshots_release_id_fkey" FOREIGN KEY ("release_id") REFERENCES "icecream"."release"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "analytics_audience_snapshots_release_date_dim_idx" ON "icecream"."analytics_audience_snapshots"("release_id", "report_date", "dimension");
CREATE INDEX IF NOT EXISTS "analytics_audience_snapshots_user_date_dim_idx" ON "icecream"."analytics_audience_snapshots"("user_id", "report_date", "dimension");
CREATE INDEX IF NOT EXISTS "analytics_audience_snapshots_date_dim_idx" ON "icecream"."analytics_audience_snapshots"("report_date", "dimension");
