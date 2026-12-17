-- CreateTable
CREATE TABLE "icecream"."partner_showcases" (
    "partner_id" UUID NOT NULL,
    "draft_slug" VARCHAR(50) NOT NULL,
    "draft" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "review_status" VARCHAR(24) NOT NULL DEFAULT 'empty',
    "review_reason" TEXT,
    "approved_revision" INTEGER,
    "approved" JSONB,
    "published_slug" VARCHAR(50),
    "published" JSONB,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "partner_showcases_pkey" PRIMARY KEY ("partner_id")
);

-- CreateTable
CREATE TABLE "icecream"."partner_showcase_services" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "partner_id" UUID NOT NULL,
    "slug" VARCHAR(50) NOT NULL,
    "content" JSONB NOT NULL,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "hidden" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "partner_showcase_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "icecream"."partner_showcase_portfolio" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "partner_id" UUID NOT NULL,
    "content" JSONB NOT NULL,

    CONSTRAINT "partner_showcase_portfolio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "icecream"."partner_showcase_moderation" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "partner_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "action" VARCHAR(24) NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_showcase_moderation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "partner_showcases_draft_slug_key" ON "icecream"."partner_showcases"("draft_slug");

-- CreateIndex
CREATE UNIQUE INDEX "partner_showcases_published_slug_key" ON "icecream"."partner_showcases"("published_slug");

-- CreateIndex
CREATE INDEX "partner_showcases_review_status_partner_id_idx" ON "icecream"."partner_showcases"("review_status", "partner_id");

-- CreateIndex
CREATE UNIQUE INDEX "partner_showcase_services_partner_id_slug_key" ON "icecream"."partner_showcase_services"("partner_id", "slug");

-- CreateIndex
CREATE INDEX "partner_showcase_portfolio_partner_id_idx" ON "icecream"."partner_showcase_portfolio"("partner_id");

-- CreateIndex
CREATE INDEX "partner_showcase_moderation_partner_id_created_at_idx" ON "icecream"."partner_showcase_moderation"("partner_id", "created_at");

-- AddForeignKey
ALTER TABLE "icecream"."partner_showcase_services" ADD CONSTRAINT "partner_showcase_services_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "icecream"."partner_showcases"("partner_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "icecream"."partner_showcase_portfolio" ADD CONSTRAINT "partner_showcase_portfolio_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "icecream"."partner_showcases"("partner_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "icecream"."partner_showcase_moderation" ADD CONSTRAINT "partner_showcase_moderation_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "icecream"."partner_showcases"("partner_id") ON DELETE CASCADE ON UPDATE CASCADE;


-- The existing partner_accounts table is maintained by SQL migrations.
ALTER TABLE "icecream"."partner_showcases" ADD CONSTRAINT "partner_showcases_partner_account_fkey"
  FOREIGN KEY ("partner_id") REFERENCES "icecream"."partner_accounts" ("id") ON DELETE CASCADE;
ALTER TABLE "icecream"."partner_showcases" ADD CONSTRAINT "partner_showcases_state_check"
  CHECK ("review_status" IN ('empty','pending','changes_requested','approved','rejected','suspended'));
ALTER TABLE "icecream"."partner_showcases" ADD CONSTRAINT "partner_showcases_publication_check"
  CHECK (("published" IS NULL) = ("published_slug" IS NULL));
