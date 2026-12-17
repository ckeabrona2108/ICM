-- CreateTable
CREATE TABLE "icecream"."partner_projects" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "partner_id" UUID NOT NULL,
    "partner_user_id" UUID NOT NULL,
    "client_user_id" UUID,
    "request_id" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "deadline" DATE,
    "status" VARCHAR(24) NOT NULL,
    "invite_email" TEXT NOT NULL,
    "invite_hash" CHAR(64),
    "invite_expires_at" TIMESTAMPTZ(6),
    "invited_at" TIMESTAMPTZ(6),
    "proposed_file_id" UUID,
    "approved_file_id" UUID,
    "release_id" UUID,
    "partner_read_at" TIMESTAMPTZ(6),
    "client_read_at" TIMESTAMPTZ(6),
    "partner_unread" BOOLEAN NOT NULL DEFAULT false,
    "client_unread" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "partner_projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "icecream"."partner_project_messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "attachment_ids" UUID[],
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_project_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "icecream"."partner_project_files" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "label" TEXT NOT NULL,
    "comment" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "state" VARCHAR(12) NOT NULL,
    "upload_expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_project_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "icecream"."partner_project_reviews" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "decision" VARCHAR(12) NOT NULL,
    "comment" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_project_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "partner_projects_request_id_key" ON "icecream"."partner_projects"("request_id");

-- CreateIndex
CREATE UNIQUE INDEX "partner_projects_invite_hash_key" ON "icecream"."partner_projects"("invite_hash");

-- CreateIndex
CREATE UNIQUE INDEX "partner_projects_release_id_key" ON "icecream"."partner_projects"("release_id");

-- CreateIndex
CREATE INDEX "partner_projects_partner_id_updated_at_idx" ON "icecream"."partner_projects"("partner_id", "updated_at");

-- CreateIndex
CREATE INDEX "partner_projects_partner_user_id_updated_at_idx" ON "icecream"."partner_projects"("partner_user_id", "updated_at");

-- CreateIndex
CREATE INDEX "partner_projects_client_user_id_updated_at_idx" ON "icecream"."partner_projects"("client_user_id", "updated_at");

-- CreateIndex
CREATE INDEX "partner_project_messages_project_id_created_at_id_idx" ON "icecream"."partner_project_messages"("project_id", "created_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "partner_project_files_storage_key_key" ON "icecream"."partner_project_files"("storage_key");

-- CreateIndex
CREATE INDEX "partner_project_files_project_id_state_created_at_idx" ON "icecream"."partner_project_files"("project_id", "state", "created_at");

-- CreateIndex
CREATE INDEX "partner_project_reviews_project_id_created_at_idx" ON "icecream"."partner_project_reviews"("project_id", "created_at");

-- AddForeignKey
ALTER TABLE "icecream"."partner_project_messages" ADD CONSTRAINT "partner_project_messages_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "icecream"."partner_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "icecream"."partner_project_files" ADD CONSTRAINT "partner_project_files_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "icecream"."partner_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "icecream"."partner_project_reviews" ADD CONSTRAINT "partner_project_reviews_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "icecream"."partner_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "icecream"."partner_project_reviews" ADD CONSTRAINT "partner_project_reviews_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "icecream"."partner_project_files"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "icecream"."partner_projects" ADD CONSTRAINT "partner_projects_partner_fk"
  FOREIGN KEY ("partner_id") REFERENCES "icecream"."partner_accounts" ("id") ON DELETE CASCADE;
ALTER TABLE "icecream"."partner_projects" ADD CONSTRAINT "partner_projects_owner_fk"
  FOREIGN KEY ("partner_user_id") REFERENCES "icecream"."user" ("id") ON DELETE CASCADE;
ALTER TABLE "icecream"."partner_projects" ADD CONSTRAINT "partner_projects_client_fk"
  FOREIGN KEY ("client_user_id") REFERENCES "icecream"."user" ("id") ON DELETE SET NULL;
ALTER TABLE "icecream"."partner_projects" ADD CONSTRAINT "partner_projects_request_fk"
  FOREIGN KEY ("request_id") REFERENCES "icecream"."partner_requests" ("id") ON DELETE SET NULL;
ALTER TABLE "icecream"."partner_projects" ADD CONSTRAINT "partner_projects_release_fk"
  FOREIGN KEY ("release_id") REFERENCES "icecream"."release" ("id") ON DELETE SET NULL;
ALTER TABLE "icecream"."partner_projects" ADD CONSTRAINT "partner_projects_distinct_participants"
  CHECK ("partner_user_id" <> "client_user_id");
ALTER TABLE "icecream"."partner_projects" ADD CONSTRAINT "partner_projects_status_check"
  CHECK ("status" IN ('awaiting_confirmation','awaiting_sources','in_progress','in_review','changes_requested','master_approved','completed','cancelled'));
ALTER TABLE "icecream"."partner_project_files" ADD CONSTRAINT "partner_project_files_state_check"
  CHECK ("state" IN ('uploading','ready'));
ALTER TABLE "icecream"."partner_project_files" ADD CONSTRAINT "partner_project_files_size_check"
  CHECK ("size_bytes" > 0 AND "size_bytes" <= 209715200);
