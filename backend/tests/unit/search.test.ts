import { describe, expect, it } from "vitest";
import { buildPrefixTsQuery } from "../../src/lib/search";

describe("buildPrefixTsQuery", () => {
  it("turns words into an AND-ed prefix tsquery", () => {
    expect(buildPrefixTsQuery("Designing Calm interfaces!")).toBe(
      "designing:* & calm:* & interfaces:*",
    );
  });

  it("lowercases and strips diacritics so accents don't split matches", () => {
    expect(buildPrefixTsQuery("Café RÉSUMÉ")).toBe("cafe:* & resume:*");
  });

  it("de-duplicates repeated tokens", () => {
    expect(buildPrefixTsQuery("the The THE")).toBe("the:*");
  });

  it("neutralises tsquery syntax by keeping only letters and numbers", () => {
    const query = buildPrefixTsQuery("foo | bar & !baz (qux):* <-> 'injection'");
    expect(query).toBe("foo:* & bar:* & baz:* & qux:* & injection:*");
  });

  it("returns null when there is nothing searchable", () => {
    expect(buildPrefixTsQuery("")).toBeNull();
    expect(buildPrefixTsQuery("   ")).toBeNull();
    expect(buildPrefixTsQuery("!!! ??? ...")).toBeNull();
    expect(buildPrefixTsQuery("🚀✨")).toBeNull();
  });

  it("caps the number of tokens so queries stay bounded", () => {
    const words = Array.from({ length: 30 }, (_, index) => `word${index}`).join(" ");
    const query = buildPrefixTsQuery(words);
    expect(query).not.toBeNull();
    expect(query!.split(" & ")).toHaveLength(12);
    expect(query).not.toContain("word12");
  });

  it("truncates very long tokens", () => {
    const token = "a".repeat(80);
    const query = buildPrefixTsQuery(token);
    expect(query).toBe(`${"a".repeat(48)}:*`);
  });
});
