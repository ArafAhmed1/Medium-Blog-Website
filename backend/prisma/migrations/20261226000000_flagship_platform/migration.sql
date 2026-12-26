-- Flagship platform migration: server-side sessions, notifications, view
-- deduplication, durable job queue, and Postgres full-text search vectors.

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('LIKE', 'COMMENT', 'REPLY', 'FOLLOW', 'NEW_POST');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('PENDING', 'RUNNING', 'DONE', 'FAILED');

-- AlterTable
ALTER TABLE "Post" ADD COLUMN "searchVector" tsvector;

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userAgent" VARCHAR(512),
    "ip" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "recipientId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "postId" TEXT,
    "commentId" TEXT,
    "dedupeKey" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PostView" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "viewerKey" VARCHAR(96) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PostView_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "runAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "lastError" TEXT,
    "lockedAt" TIMESTAMP(3),
    "lockedBy" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "User_createdAt_idx" ON "User"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_dedupeKey_key" ON "Notification"("dedupeKey");

-- CreateIndex
CREATE INDEX "Notification_recipientId_createdAt_idx" ON "Notification"("recipientId", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_recipientId_readAt_idx" ON "Notification"("recipientId", "readAt");

-- CreateIndex
CREATE INDEX "PostView_postId_viewerKey_createdAt_idx" ON "PostView"("postId", "viewerKey", "createdAt");

-- CreateIndex
CREATE INDEX "PostView_createdAt_idx" ON "PostView"("createdAt");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE INDEX "Job_status_runAt_idx" ON "Job"("status", "runAt");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "Comment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostView" ADD CONSTRAINT "PostView_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ----------------------------------------------------------------------------
-- Full-text search: weighted tsvector maintained by triggers.
--   A = title, B = tags + author name/username + excerpt, C = content
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION inkwell_post_tsv(p "Post") RETURNS tsvector AS $$
  SELECT
    setweight(to_tsvector('english', coalesce(p."title", '')), 'A') ||
    setweight(to_tsvector('english', coalesce(p."excerpt", '')), 'B') ||
    setweight(
      to_tsvector(
        'english',
        coalesce(
          (
            SELECT string_agg(t."name", ' ')
            FROM "_PostToTag" pt
            JOIN "Tag" t ON t."id" = pt."B"
            WHERE pt."A" = p."id"
          ),
          ''
        )
      ),
      'B'
    ) ||
    setweight(to_tsvector('english', coalesce(p."content", '')), 'C') ||
    setweight(
      to_tsvector(
        'english',
        coalesce(
          (SELECT u."name" || ' ' || u."username" FROM "User" u WHERE u."id" = p."authorId"),
          ''
        )
      ),
      'B'
    );
$$ LANGUAGE sql STABLE;

-- Recomputes one post's vector. Called from triggers (depth >= 1), so the
-- BEFORE trigger on "Post" stays dormant and there is no recursion.
CREATE OR REPLACE FUNCTION inkwell_refresh_post_search_vector(target_id text) RETURNS void AS $$
  UPDATE "Post" SET "searchVector" = inkwell_post_tsv("Post") WHERE "id" = target_id;
$$ LANGUAGE sql;

CREATE OR REPLACE FUNCTION inkwell_posts_search_vector() RETURNS trigger AS $$
BEGIN
  NEW."searchVector" := inkwell_post_tsv(NEW);
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER posts_search_vector
BEFORE INSERT OR UPDATE ON "Post"
FOR EACH ROW
WHEN (pg_trigger_depth() = 0)
EXECUTE FUNCTION inkwell_posts_search_vector();

CREATE OR REPLACE FUNCTION inkwell_post_tags_search_vector() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM inkwell_refresh_post_search_vector(OLD."A");
    RETURN OLD;
  END IF;
  PERFORM inkwell_refresh_post_search_vector(NEW."A");
  IF TG_OP = 'UPDATE' AND OLD."A" IS DISTINCT FROM NEW."A" THEN
    PERFORM inkwell_refresh_post_search_vector(OLD."A");
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER post_tags_search_vector
AFTER INSERT OR UPDATE OR DELETE ON "_PostToTag"
FOR EACH ROW
EXECUTE FUNCTION inkwell_post_tags_search_vector();

CREATE OR REPLACE FUNCTION inkwell_user_posts_search_vector() RETURNS trigger AS $$
BEGIN
  UPDATE "Post" SET "searchVector" = inkwell_post_tsv("Post") WHERE "authorId" = NEW."id";
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_search_vector
AFTER UPDATE OF "name", "username" ON "User"
FOR EACH ROW
WHEN (OLD."name" IS DISTINCT FROM NEW."name" OR OLD."username" IS DISTINCT FROM NEW."username")
EXECUTE FUNCTION inkwell_user_posts_search_vector();

CREATE OR REPLACE FUNCTION inkwell_tag_posts_search_vector() RETURNS trigger AS $$
BEGIN
  UPDATE "Post" p
  SET "searchVector" = inkwell_post_tsv(p)
  WHERE p."id" IN (SELECT pt."A" FROM "_PostToTag" pt WHERE pt."B" = NEW."id");
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER tags_search_vector
AFTER UPDATE OF "name" ON "Tag"
FOR EACH ROW
WHEN (OLD."name" IS DISTINCT FROM NEW."name")
EXECUTE FUNCTION inkwell_tag_posts_search_vector();

-- Backfill existing posts, then build the GIN index.
UPDATE "Post" SET "searchVector" = inkwell_post_tsv("Post");

CREATE INDEX "Post_searchVector_idx" ON "Post" USING GIN ("searchVector");
