import { randomBytes } from "node:crypto";

/** URL-safe slug from any title. Keeps Unicode letters/numbers through NFKD. */
export function slugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72)
    .replace(/-+$/g, "");
}

export function generatePostSlug(title: string): string {
  const base = slugify(title) || "story";
  const suffix = randomBytes(3).toString("hex");
  return `${base}-${suffix}`;
}

/** Word count → reading time at a relaxed 220 words per minute. */
export function calculateReadingTime(content: string): number {
  const plain = content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_~|-]/g, " ");
  const words = plain.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 220));
}

/** Plain-text excerpt derived from Markdown, truncated on a word boundary. */
export function buildExcerpt(content: string, maxLength = 180): string {
  const plain = content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/[*_~]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (plain.length <= maxLength) return plain;
  const cut = plain.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > maxLength * 0.6 ? lastSpace : maxLength).trimEnd()}…`;
}

/** Display name for a tag: trims, collapses spaces, preserves intentional casing. */
export function cleanTagName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").slice(0, 24);
}

export function tagSlug(raw: string): string {
  return slugify(raw).slice(0, 32);
}
