import type { PrismaClient } from "@prisma/client";
import type {
  SearchHit,
  SearchPerson,
  SearchResponse,
  TrendingTag,
} from "@inkwell/common";
import { searchPostIds } from "../lib/search";
import {
  buildPostSummarySelect,
  publicAuthorSelect,
  toPostSummary,
  type PostSummaryRow,
  type PublicAuthorRow,
} from "../lib/serializers";
import { tagSlug } from "../lib/text";

export type SearchType = "all" | "posts" | "people" | "tags";

export interface SearchParams {
  query: string;
  type: SearchType;
  limit: number;
  viewerId?: string;
}

async function searchPosts(
  prisma: PrismaClient,
  query: string,
  limit: number,
  viewerId?: string,
): Promise<SearchHit[]> {
  const ranked = await searchPostIds(prisma, {
    rawQuery: query,
    published: true,
    limit,
    offset: 0,
  });
  if (!ranked || ranked.ids.length === 0) return [];

  const rows = await prisma.post.findMany({
    where: { id: { in: ranked.ids } },
    select: buildPostSummarySelect(viewerId),
  });
  const byId = new Map((rows as PostSummaryRow[]).map((row) => [row.id, row]));
  const hits: SearchHit[] = [];
  for (const id of ranked.ids) {
    const row = byId.get(id);
    if (!row) continue;
    const post = toPostSummary(row);
    hits.push({
      ...post,
      snippet: ranked.snippets.get(id) || post.excerpt,
    });
  }
  return hits;
}

interface PersonRow extends PublicAuthorRow {
  _count: { followers: number; posts: number };
}

async function searchPeople(
  prisma: PrismaClient,
  query: string,
  limit: number,
): Promise<SearchPerson[]> {
  const words = query.split(/\s+/).filter(Boolean).slice(0, 4);
  if (words.length === 0) return [];

  const rows = (await prisma.user.findMany({
    where: {
      AND: words.map((word) => ({
        OR: [
          { name: { contains: word, mode: "insensitive" as const } },
          { username: { contains: word.toLowerCase(), mode: "insensitive" as const } },
        ],
      })),
    },
    select: {
      ...publicAuthorSelect,
      _count: {
        select: {
          followers: true,
          posts: { where: { published: true } },
        },
      },
    },
    orderBy: [{ followers: { _count: "desc" } }, { createdAt: "asc" }],
    take: limit,
  })) as PersonRow[];

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    username: row.username,
    bio: row.bio,
    avatarUrl: row.avatarUrl,
    stats: {
      followers: row._count.followers,
      posts: row._count.posts,
    },
  }));
}

async function searchTags(
  prisma: PrismaClient,
  query: string,
  limit: number,
): Promise<TrendingTag[]> {
  const needle = tagSlug(query) || query.toLowerCase();
  const rows = await prisma.tag.findMany({
    where: {
      OR: [
        { slug: { contains: needle, mode: "insensitive" } },
        { name: { contains: query, mode: "insensitive" } },
      ],
    },
    select: {
      name: true,
      slug: true,
      _count: { select: { posts: { where: { published: true } } } },
    },
    take: 50,
  });

  return rows
    .map((tag) => ({ name: tag.name, slug: tag.slug, count: tag._count.posts }))
    .filter((tag) => tag.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/** Unified search across stories, writers, and topics. */
export async function searchContent(
  prisma: PrismaClient,
  params: SearchParams,
): Promise<SearchResponse> {
  const startedAt = performance.now();
  const query = params.query.trim();
  const wantPosts = params.type === "all" || params.type === "posts";
  const wantPeople = params.type === "all" || params.type === "people";
  const wantTags = params.type === "all" || params.type === "tags";

  const [posts, people, tags] = await Promise.all([
    wantPosts ? searchPosts(prisma, query, params.limit, params.viewerId) : Promise.resolve([]),
    wantPeople ? searchPeople(prisma, query, params.limit) : Promise.resolve([]),
    wantTags ? searchTags(prisma, query, params.limit) : Promise.resolve([]),
  ]);

  return {
    query,
    posts,
    people,
    tags,
    tookMs: Math.max(0, Math.round(performance.now() - startedAt)),
  };
}
