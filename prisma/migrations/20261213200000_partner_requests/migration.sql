-- CreateTable
CREATE TABLE "icecream"."partner_requests" (
    "id" UUID NOT NULL,
    "partner_id" UUID NOT NULL,
    "service_id" UUID,
    "service_title" TEXT,
    "client_user_id" UUID,
    "client_name" TEXT NOT NULL,
    "client_email" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "budget" TEXT NOT NULL,
    "desired_date" DATE,
    "status" VARCHAR(24) NOT NULL DEFAULT 'awaiting_email',
    "note" TEXT NOT NULL DEFAULT '',
    "ip_digest" CHAR(64) NOT NULL,
    "dedup_digest" CHAR(64) NOT NULL,
    "code_digest" CHAR(64),
    "code_expires_at" TIMESTAMPTZ(6) NOT NULL,
    "code_attempts" INTEGER NOT NULL DEFAULT 0,
    "confirmed_at" TIMESTAMPTZ(6),
    "spam_reported_at" TIMESTAMPTZ(6),
    "spam_resolution" VARCHAR(12),
    "spam_resolved_by" UUID,
    "spam_resolved_at" TIMESTAMPTZ(6),
    "spam_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "icecream"."partner_request_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "request_id" UUID NOT NULL,
    "actor_id" UUID,
    "status" VARCHAR(24) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_request_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "icecream"."partner_notification_events" (
    "id" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),
    "error" TEXT,

    CONSTRAINT "partner_notification_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "partner_requests_partner_id_confirmed_at_id_idx" ON "icecream"."partner_requests"("partner_id", "confirmed_at", "id");

-- CreateIndex
CREATE INDEX "partner_requests_partner_id_status_id_idx" ON "icecream"."partner_requests"("partner_id", "status", "id");

-- CreateIndex
CREATE INDEX "partner_requests_client_email_created_at_idx" ON "icecream"."partner_requests"("client_email", "created_at");

-- CreateIndex
CREATE INDEX "partner_requests_ip_digest_created_at_idx" ON "icecream"."partner_requests"("ip_digest", "created_at");

-- CreateIndex
CREATE INDEX "partner_requests_dedup_digest_created_at_idx" ON "icecream"."partner_requests"("dedup_digest", "created_at");

-- CreateIndex
CREATE INDEX "partner_requests_created_at_idx" ON "icecream"."partner_requests"("created_at");

-- CreateIndex
CREATE INDEX "partner_requests_spam_reported_at_id_idx" ON "icecream"."partner_requests"("spam_reported_at", "id");

-- CreateIndex
CREATE INDEX "partner_request_history_request_id_created_at_idx" ON "icecream"."partner_request_history"("request_id", "created_at");

-- AddForeignKey
ALTER TABLE "icecream"."partner_request_history" ADD CONSTRAINT "partner_request_history_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "icecream"."partner_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "icecream"."partner_requests" ADD CONSTRAINT "partner_requests_partner_fk"
  FOREIGN KEY ("partner_id") REFERENCES "icecream"."partner_accounts" ("id") ON DELETE CASCADE;
ALTER TABLE "icecream"."partner_requests" ADD CONSTRAINT "partner_requests_service_fk"
  FOREIGN KEY ("service_id") REFERENCES "icecream"."partner_showcase_services" ("id") ON DELETE SET NULL;
ALTER TABLE "icecream"."partner_requests" ADD CONSTRAINT "partner_requests_client_fk"
  FOREIGN KEY ("client_user_id") REFERENCES "icecream"."user" ("id") ON DELETE SET NULL;
ALTER TABLE "icecream"."partner_requests" ADD CONSTRAINT "partner_requests_status_check"
  CHECK ("status" IN ('awaiting_email','new','reviewing','needs_details','negotiating','accepted','rejected','project','completed','cancelled'));
ALTER TABLE "icecream"."partner_requests" ADD CONSTRAINT "partner_requests_verification_check"
  CHECK (("status" = 'awaiting_email') = ("confirmed_at" IS NULL));
