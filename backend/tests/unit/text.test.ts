import { describe, expect, it } from "vitest";
import {
  buildExcerpt,
  calculateReadingTime,
  cleanTagName,
  generatePostSlug,
  slugify,
  tagSlug,
} from "../../src/lib/text";

describe("slugify", () => {
  it("lowercases and hyphenates words", () => {
    expect(slugify("Hello, World!")).toBe("hello-world");
  });

  it("strips diacritics instead of dropping letters", () => {
    expect(slugify("Café Déjà Vu")).toBe("cafe-deja-vu");
  });

  it("collapses repeated separators and trims edges", () => {
    expect(slugify("  --A   B__C--  ")).toBe("a-b-c");
  });

  it("returns an empty string when nothing slug-worthy remains", () => {
    expect(slugify("!!!")).toBe("");
  });

  it("truncates long input to 72 characters without leaving a trailing hyphen", () => {
    expect(slugify("a".repeat(100))).toHaveLength(72);
    const boundary = slugify(`${"a".repeat(71)} b`);
    expect(boundary).toBe("a".repeat(71));
    expect(boundary.endsWith("-")).toBe(false);
  });
});

describe("generatePostSlug", () => {
  it("builds a readable slug with a random six-character suffix", () => {
    const slug = generatePostSlug("Designing Calm Interfaces");
    expect(slug).toMatch(/^designing-calm-interfaces-[0-9a-f]{6}$/);
  });

  it("falls back to 'story' when the title has no slug-worthy characters", () => {
    expect(generatePostSlug("!!!")).toMatch(/^story-[0-9a-f]{6}$/);
  });

  it("does not generate the same slug twice in a row", () => {
    const slugs = new Set(Array.from({ length: 20 }, () => generatePostSlug("Same Title")));
    expect(slugs.size).toBe(20);
  });
});

describe("calculateReadingTime", () => {
  it("always returns at least one minute", () => {
    expect(calculateReadingTime("")).toBe(1);
    expect(calculateReadingTime("   ")).toBe(1);
  });

  it("uses 220 words per minute and rounds up", () => {
    expect(calculateReadingTime(Array.from({ length: 220 }, () => "word").join(" "))).toBe(1);
    expect(calculateReadingTime(Array.from({ length: 221 }, () => "word").join(" "))).toBe(2);
    expect(calculateReadingTime(Array.from({ length: 441 }, () => "word").join(" "))).toBe(3);
  });

  it("ignores fenced code blocks and inline code", () => {
    const code = Array.from({ length: 600 }, () => "const").join(" ");
    const markdown = `Two words\n\n\`\`\`ts\n${code}\n\`\`\`\n\n\`inline tokens here\``;
    expect(calculateReadingTime(markdown)).toBe(1);
  });

  it("counts link text but not the URL", () => {
    const words = Array.from({ length: 219 }, (_, index) => `word${index}`).join(" ");
    // 219 words + "docs" = 220 words, plus a URL that must not be counted.
    const markdown = `${words} [docs](https://example.com/a/b/c/d/e/f/g)`;
    expect(calculateReadingTime(markdown)).toBe(1);
  });

  it("treats markdown formatting characters as separators", () => {
    expect(calculateReadingTime("**bold** _italic_ > quote # heading - list")).toBe(1);
  });
});

describe("buildExcerpt", () => {
  it("strips common markdown syntax and collapses whitespace", () => {
    expect(buildExcerpt("# Heading\n\nSome **bold** and [linked](https://example.com) text.")).toBe(
      "Heading Some bold and linked text.",
    );
  });

  it("removes fenced code blocks", () => {
    expect(buildExcerpt("Intro\n```js\nconst x = 1;\n```\nOutro")).toBe("Intro Outro");
  });

  it("returns short content untouched", () => {
    expect(buildExcerpt("A short excerpt.", 180)).toBe("A short excerpt.");
  });

  it("truncates on a word boundary and appends an ellipsis", () => {
    const excerpt = buildExcerpt("word ".repeat(100), 40);
    expect(excerpt).toBe("word word word word word word word word…");
    expect(excerpt.length).toBeLessThanOrEqual(41);
  });

  it("hard-cuts single words longer than the limit", () => {
    const excerpt = buildExcerpt("a".repeat(50), 20);
    expect(excerpt).toBe(`${"a".repeat(20)}…`);
  });

  it("respects the default 180-character budget", () => {
    const excerpt = buildExcerpt("sentence ".repeat(60));
    expect(excerpt.length).toBeLessThanOrEqual(181);
    expect(excerpt.endsWith("…")).toBe(true);
  });
});

describe("tag helpers", () => {
  it("cleans tag names while preserving intentional casing", () => {
    expect(cleanTagName("  Design   Systems  ")).toBe("Design Systems");
    expect(cleanTagName("x".repeat(40))).toHaveLength(24);
  });

  it("slugifies tags for stable URLs", () => {
    expect(tagSlug("Machine Learning")).toBe("machine-learning");
    expect(tagSlug("Design Systems")).toBe("design-systems");
    expect(tagSlug("Node.js")).toBe("node-js");
    expect(tagSlug("Café")).toBe("cafe");
  });
});
