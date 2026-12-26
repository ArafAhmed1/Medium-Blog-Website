import { Router } from "express";
import type { AppDeps } from "../types";

const FEED_LIMIT = 20;
const CACHE_CONTROL = "public, max-age=300, stale-while-revalidate=600";

/** Escapes text for XML text nodes and attribute values. */
export function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function rfc822(date: Date): string {
  return date.toUTCString();
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function postUrl(appUrl: string, slug: string): string {
  return `${appUrl}/blog/${slug}`;
}

function profileUrl(appUrl: string, username: string): string {
  return `${appUrl}/profile/${username}`;
}

/**
 * Public discovery surfaces: RSS, sitemap and robots.txt. All three are
 * generated from the database using `APP_URL`, so vanity domains work without
 * configuration changes.
 */
export function createFeedRouter(deps: AppDeps): Router {
  const { prisma, config } = deps;
  const router = Router();

  router.get("/feed.xml", async (_req, res) => {
    const appUrl = config.appUrl;
    const posts = await prisma.post.findMany({
      where: { published: true },
      orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
      take: FEED_LIMIT,
      select: {
        slug: true,
        title: true,
        excerpt: true,
        publishedAt: true,
        createdAt: true,
        author: { select: { name: true, username: true } },
        tags: { select: { name: true }, orderBy: { name: "asc" } },
      },
    });

    const lastBuildDate = posts.find((post) => post.publishedAt)?.publishedAt ?? new Date();

    const items = posts
      .map((post) => {
        const url = postUrl(appUrl, post.slug);
        const published = post.publishedAt ?? post.createdAt;
        const categories = post.tags
          .map((tag) => `      <category>${xmlEscape(tag.name)}</category>`)
          .join("\n");
        return [
          "    <item>",
          `      <title>${xmlEscape(post.title)}</title>`,
          `      <link>${xmlEscape(url)}</link>`,
          `      <guid isPermaLink="true">${xmlEscape(url)}</guid>`,
          `      <pubDate>${rfc822(published)}</pubDate>`,
          `      <dc:creator>${xmlEscape(post.author.name)}</dc:creator>`,
          `      <description>${xmlEscape(post.excerpt)}</description>`,
          categories,
          "    </item>",
        ]
          .filter(Boolean)
          .join("\n");
      })
      .join("\n");

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>Inkwell — Stories worth reading</title>
    <link>${xmlEscape(appUrl)}</link>
    <description>Essays on engineering craft, product, design, and the quiet work of building software that lasts.</description>
    <language>en</language>
    <lastBuildDate>${rfc822(lastBuildDate)}</lastBuildDate>
    <atom:link href="${xmlEscape(`${appUrl}/feed.xml`)}" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`;

    res.setHeader("Content-Type", "application/rss+xml; charset=utf-8");
    res.setHeader("Cache-Control", CACHE_CONTROL);
    res.send(xml);
  });

  router.get("/sitemap.xml", async (_req, res) => {
    const appUrl = config.appUrl;
    const [posts, users] = await Promise.all([
      prisma.post.findMany({
        where: { published: true },
        orderBy: { publishedAt: "desc" },
        select: { slug: true, updatedAt: true },
        take: 5000,
      }),
      prisma.user.findMany({
        orderBy: { createdAt: "desc" },
        select: { username: true },
        take: 5000,
      }),
    ]);

    const urls = [
      `  <url>\n    <loc>${xmlEscape(`${appUrl}/`)}</loc>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>`,
      ...posts.map(
        (post) =>
          `  <url>\n    <loc>${xmlEscape(postUrl(appUrl, post.slug))}</loc>\n    <lastmod>${isoDate(post.updatedAt)}</lastmod>\n    <priority>0.8</priority>\n  </url>`,
      ),
      ...users.map(
        (user) =>
          `  <url>\n    <loc>${xmlEscape(profileUrl(appUrl, user.username))}</loc>\n    <priority>0.5</priority>\n  </url>`,
      ),
    ].join("\n");

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;

    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Cache-Control", CACHE_CONTROL);
    res.send(xml);
  });

  router.get("/robots.txt", (_req, res) => {
    const appUrl = config.appUrl;
    const body = `User-agent: *
Allow: /
Disallow: /api/
Disallow: /settings
Disallow: /write
Disallow: /dashboard
Disallow: /bookmarks

Sitemap: ${appUrl}/sitemap.xml
`;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", CACHE_CONTROL);
    res.send(body);
  });

  return router;
}
