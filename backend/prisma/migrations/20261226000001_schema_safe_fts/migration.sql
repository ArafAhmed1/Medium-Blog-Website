-- Make full-text search triggers schema-safe.
--
-- Prisma's `?schema=` parameter qualifies ORM queries, but a connection's
-- `search_path` stays `"$user", public`. Unqualified function calls inside
-- triggers that live in another schema (for example an `inkwell_test` schema)
-- would therefore resolve against `public` and fail with "function does not
-- exist". Every reference below is qualified at runtime with
-- `TG_TABLE_SCHEMA` through dynamic SQL, so the same triggers work in any
-- schema without touching session settings.

-- Computes the weighted search document for one post. Row values are passed
-- in explicitly so BEFORE INSERT/UPDATE triggers see the pending NEW values,
-- while tags and the author name are looked up in the owning schema.
CREATE OR REPLACE FUNCTION inkwell_post_search_document(
  target_id text,
  target_title text,
  target_excerpt text,
  target_content text,
  target_author_id text,
  target_schema text
) RETURNS tsvector AS $$
DECLARE
  doc tsvector;
BEGIN
  EXECUTE format($sql$
    SELECT
      setweight(to_tsvector('english', coalesce($2, '')), 'A') ||
      setweight(to_tsvector('english', coalesce($3, '')), 'B') ||
      setweight(to_tsvector('english', coalesce((
        SELECT string_agg(t."name", ' ')
        FROM %1$I."_PostToTag" pt
        JOIN %1$I."Tag" t ON t."id" = pt."B"
        WHERE pt."A" = $1
      ), '')), 'B') ||
      setweight(to_tsvector('english', coalesce($4, '')), 'C') ||
      setweight(to_tsvector('english', coalesce((
        SELECT u."name" || ' ' || u."username"
        FROM %1$I."User" u
        WHERE u."id" = $5
      ), '')), 'B')
  $sql$, target_schema)
  INTO doc
  USING target_id, target_title, target_excerpt, target_content, target_author_id;
  RETURN coalesce(doc, ''::tsvector);
END;
$$ LANGUAGE plpgsql;

-- BEFORE INSERT OR UPDATE on "Post" (top-level statements only, so refreshes
-- triggered by tag/user changes don't recurse).
CREATE OR REPLACE FUNCTION inkwell_posts_search_vector() RETURNS trigger AS $$
BEGIN
  EXECUTE format(
    'SELECT %I.inkwell_post_search_document($1, $2, $3, $4, $5, $6)',
    TG_TABLE_SCHEMA
  )
  INTO NEW."searchVector"
  USING NEW."id", NEW."title", NEW."excerpt", NEW."content", NEW."authorId", TG_TABLE_SCHEMA;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- AFTER INSERT OR UPDATE OR DELETE on "_PostToTag": recompute the affected post.
CREATE OR REPLACE FUNCTION inkwell_post_tags_search_vector() RETURNS trigger AS $$
DECLARE
  refresh_sql text;
BEGIN
  refresh_sql := format(
    'UPDATE %1$I."Post" p
        SET "searchVector" = %1$I.inkwell_post_search_document(p."id", p."title", p."excerpt", p."content", p."authorId", $1)
      WHERE p."id" = $2',
    TG_TABLE_SCHEMA
  );

  IF TG_OP = 'DELETE' THEN
    EXECUTE refresh_sql USING TG_TABLE_SCHEMA, OLD."A";
    RETURN OLD;
  END IF;

  EXECUTE refresh_sql USING TG_TABLE_SCHEMA, NEW."A";
  IF TG_OP = 'UPDATE' AND OLD."A" IS DISTINCT FROM NEW."A" THEN
    EXECUTE refresh_sql USING TG_TABLE_SCHEMA, OLD."A";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- AFTER UPDATE OF name/username on "User": refresh all posts by that author.
CREATE OR REPLACE FUNCTION inkwell_user_posts_search_vector() RETURNS trigger AS $$
BEGIN
  EXECUTE format(
    'UPDATE %1$I."Post" p
        SET "searchVector" = %1$I.inkwell_post_search_document(p."id", p."title", p."excerpt", p."content", p."authorId", $1)
      WHERE p."authorId" = $2',
    TG_TABLE_SCHEMA
  ) USING TG_TABLE_SCHEMA, NEW."id";
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- AFTER UPDATE OF name on "Tag": refresh every post carrying that tag.
CREATE OR REPLACE FUNCTION inkwell_tag_posts_search_vector() RETURNS trigger AS $$
BEGIN
  EXECUTE format(
    'UPDATE %1$I."Post" p
        SET "searchVector" = %1$I.inkwell_post_search_document(p."id", p."title", p."excerpt", p."content", p."authorId", $1)
      WHERE p."id" IN (SELECT pt."A" FROM %1$I."_PostToTag" pt WHERE pt."B" = $2)',
    TG_TABLE_SCHEMA
  ) USING TG_TABLE_SCHEMA, NEW."id";
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Recreate the triggers so they bind to the new functions in this schema.
DROP TRIGGER IF EXISTS posts_search_vector ON "Post";
CREATE TRIGGER posts_search_vector
BEFORE INSERT OR UPDATE ON "Post"
FOR EACH ROW
WHEN (pg_trigger_depth() = 0)
EXECUTE FUNCTION inkwell_posts_search_vector();

DROP TRIGGER IF EXISTS post_tags_search_vector ON "_PostToTag";
CREATE TRIGGER post_tags_search_vector
AFTER INSERT OR UPDATE OR DELETE ON "_PostToTag"
FOR EACH ROW
EXECUTE FUNCTION inkwell_post_tags_search_vector();

DROP TRIGGER IF EXISTS users_search_vector ON "User";
CREATE TRIGGER users_search_vector
AFTER UPDATE OF "name", "username" ON "User"
FOR EACH ROW
WHEN (OLD."name" IS DISTINCT FROM NEW."name" OR OLD."username" IS DISTINCT FROM NEW."username")
EXECUTE FUNCTION inkwell_user_posts_search_vector();

DROP TRIGGER IF EXISTS tags_search_vector ON "Tag";
CREATE TRIGGER tags_search_vector
AFTER UPDATE OF "name" ON "Tag"
FOR EACH ROW
WHEN (OLD."name" IS DISTINCT FROM NEW."name")
EXECUTE FUNCTION inkwell_tag_posts_search_vector();

-- The v1 helpers were not schema-safe; nothing references them any more.
DROP FUNCTION IF EXISTS inkwell_post_tsv("Post");
DROP FUNCTION IF EXISTS inkwell_refresh_post_search_vector(text);

-- Re-backfill every post using the schema-safe implementation.
UPDATE "Post" p
SET "searchVector" = inkwell_post_search_document(
  p."id", p."title", p."excerpt", p."content", p."authorId", current_schema()
);
