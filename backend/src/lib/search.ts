import { Prisma, type PrismaClient } from "@prisma/client";
import { tableRef } from "./prisma";

const MAX_SEARCH_TOKENS = 12;

/**
 * Turns free-form user input into a safe prefix tsquery:
 *   "Designing calm, interfaces!" -> "designing:* & calm:* & interfaces:*"
 * Only letters and numbers survive, so user input can never inject tsquery
 * operators. Prefix matching gives search-as-you-type behaviour ("desig"
 * already finds "Designing").
 */
export function buildPrefixTsQuery(raw: string): string | null {
  const normalized = raw
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
  const tokens = normalized.match(/[\p{L}\p{N}]+/gu) ?? [];
  const unique: string[] = [];
  for (const token of tokens) {
    const trimmed = token.slice(0, 48);
    if (!trimmed || unique.includes(trimmed)) continue;
    unique.push(trimmed);
    if (unique.length >= MAX_SEARCH_TOKENS) break;
  }
  if (unique.length === 0) return null;
  return unique.map((token) => `${token}:*`).join(" & ");
}

export interface RankedPostSearchParams {
  rawQuery: string;
  /** true = published only, false = drafts only, null = both. */
  published: boolean | null;
  authorId?: string | null;
  authorUsername?: string | null;
  tagSlug?: string | null;
  followingViewerId?: string | null;
  limit: number;
  offset: number;
}

export interface RankedPostSearchResult {
  ids: string[];
  snippets: Map<string, string>;
  total: number;
}

/**
 * Ranked full-text search over posts. Uses the generated `searchVector`
 * column (GIN-indexed) and returns `ts_headline` snippets with «…» markers.
 * Returns null when the query has no searchable tokens.
 */
export async function searchPostIds(
  prisma: PrismaClient,
  params: RankedPostSearchParams,
): Promise<RankedPostSearchResult | null> {
  const tsQuery = buildPrefixTsQuery(params.rawQuery);
  if (!tsQuery) return null;

  // Raw SQL bypasses Prisma's `?schema=` qualification, so every table is
  // referenced through `tableRef` (schema-qualified + quoted).
  const post = tableRef(prisma, "Post");
  const user = tableRef(prisma, "User");
  const postToTag = tableRef(prisma, "_PostToTag");
  const tag = tableRef(prisma, "Tag");
  const follow = tableRef(prisma, "Follow");

  const conditions: Prisma.Sql[] = [Prisma.sql`p."searchVector" @@ q.tsq`];
  if (params.published !== null) {
    conditions.push(Prisma.sql`p."published" = ${params.published}`);
  }
  if (params.authorId) {
    conditions.push(Prisma.sql`p."authorId" = ${params.authorId}`);
  }
  if (params.authorUsername) {
    conditions.push(Prisma.sql`u."username" = ${params.authorUsername}`);
  }
  if (params.tagSlug !== null && params.tagSlug !== undefined) {
    conditions.push(
      Prisma.sql`EXISTS (
        SELECT 1 FROM ${postToTag} pt
        JOIN ${tag} t ON t."id" = pt."B"
        WHERE pt."A" = p."id" AND t."slug" = ${params.tagSlug}
      )`,
    );
  }
  if (params.followingViewerId) {
    conditions.push(
      Prisma.sql`EXISTS (
        SELECT 1 FROM ${follow} f
        WHERE f."followerId" = ${params.followingViewerId} AND f."followingId" = p."authorId"
      )`,
    );
  }
  const where = Prisma.join(conditions, " AND ");

  const [rows, countRows] = await Promise.all([
    prisma.$queryRaw<Array<{ id: string; snippet: string | null }>>(Prisma.sql`
      SELECT
        p."id",
        ts_headline(
          'english',
          p."content",
          q.tsq,
          'StartSel=«,StopSel=»,MaxWords=30,MinWords=12,ShortWord=2,MaxFragments=1,FragmentDelimiter= … '
        ) AS "snippet"
      FROM ${post} p
      JOIN ${user} u ON u."id" = p."authorId"
      CROSS JOIN (SELECT to_tsquery('english', ${tsQuery}) AS tsq) q
      WHERE ${where}
      ORDER BY ts_rank(p."searchVector", q.tsq, 32) DESC, p."publishedAt" DESC NULLS LAST, p."id" ASC
      LIMIT ${params.limit} OFFSET ${params.offset}
    `),
    prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
      SELECT count(*)::int AS "total"
      FROM ${post} p
      JOIN ${user} u ON u."id" = p."authorId"
      CROSS JOIN (SELECT to_tsquery('english', ${tsQuery}) AS tsq) q
      WHERE ${where}
    `),
  ]);

  const snippets = new Map<string, string>();
  for (const row of rows) {
    if (row.snippet) snippets.set(row.id, row.snippet);
  }

  return {
    ids: rows.map((row) => row.id),
    snippets,
    total: countRows[0]?.total ?? 0,
  };
}
