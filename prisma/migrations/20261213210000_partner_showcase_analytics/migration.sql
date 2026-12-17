-- AlterTable
ALTER TABLE "icecream"."partner_requests" ADD COLUMN     "visitor_digest" CHAR(64);

-- CreateTable
CREATE TABLE "icecream"."partner_showcase_views" (
    "id" CHAR(64) NOT NULL,
    "partner_id" UUID NOT NULL,
    "service_id" UUID,
    "service_title" TEXT,
    "visitor_digest" CHAR(64) NOT NULL,
    "source" VARCHAR(180),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_showcase_views_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "icecream"."partner_showcase_attributions" (
    "user_id" UUID NOT NULL,
    "partner_id" UUID NOT NULL,
    "request_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_showcase_attributions_pkey" PRIMARY KEY ("user_id")
);

-- CreateIndex
CREATE INDEX "partner_showcase_views_partner_id_created_at_idx" ON "icecream"."partner_showcase_views"("partner_id", "created_at");

-- CreateIndex
CREATE INDEX "partner_showcase_views_partner_id_visitor_digest_created_at_idx" ON "icecream"."partner_showcase_views"("partner_id", "visitor_digest", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "partner_showcase_attributions_request_id_key" ON "icecream"."partner_showcase_attributions"("request_id");

-- CreateIndex
CREATE INDEX "partner_showcase_attributions_partner_id_created_at_idx" ON "icecream"."partner_showcase_attributions"("partner_id", "created_at");

-- CreateIndex
CREATE INDEX "partner_requests_partner_id_visitor_digest_confirmed_at_idx" ON "icecream"."partner_requests"("partner_id", "visitor_digest", "confirmed_at");


ALTER TABLE "icecream"."partner_showcase_views" ADD CONSTRAINT "partner_showcase_views_partner_fk"
  FOREIGN KEY ("partner_id") REFERENCES "icecream"."partner_accounts" ("id") ON DELETE CASCADE;
ALTER TABLE "icecream"."partner_showcase_views" ADD CONSTRAINT "partner_showcase_views_service_fk"
  FOREIGN KEY ("service_id") REFERENCES "icecream"."partner_showcase_services" ("id") ON DELETE CASCADE;
ALTER TABLE "icecream"."partner_showcase_attributions" ADD CONSTRAINT "partner_showcase_attributions_partner_fk"
  FOREIGN KEY ("partner_id") REFERENCES "icecream"."partner_accounts" ("id") ON DELETE CASCADE;
ALTER TABLE "icecream"."partner_showcase_attributions" ADD CONSTRAINT "partner_showcase_attributions_user_fk"
  FOREIGN KEY ("user_id") REFERENCES "icecream"."user" ("id") ON DELETE CASCADE;
ALTER TABLE "icecream"."partner_showcase_attributions" ADD CONSTRAINT "partner_showcase_attributions_request_fk"
  FOREIGN KEY ("request_id") REFERENCES "icecream"."partner_requests" ("id") ON DELETE SET NULL;
