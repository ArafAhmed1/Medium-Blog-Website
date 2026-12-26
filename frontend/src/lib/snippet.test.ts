import { describe, expect, it } from "vitest";
import { parseSnippet } from "./snippet";

describe("parseSnippet", () => {
  it("returns plain text as a single non-highlighted part", () => {
    expect(parseSnippet("A quiet essay about typography.")).toEqual([
      { text: "A quiet essay about typography.", highlight: false },
    ]);
  });

  it("splits highlighted spans out of surrounding text", () => {
    expect(parseSnippet("Postgres «full-text» search beats «LIKE» queries")).toEqual([
      { text: "Postgres ", highlight: false },
      { text: "full-text", highlight: true },
      { text: " search beats ", highlight: false },
      { text: "LIKE", highlight: true },
      { text: " queries", highlight: false },
    ]);
  });

  it("handles a snippet that begins or ends with a highlight", () => {
    expect(parseSnippet("«Design» systems for «teams»")).toEqual([
      { text: "Design", highlight: true },
      { text: " systems for ", highlight: false },
      { text: "teams", highlight: true },
    ]);
  });

  it("drops empty highlight markers without losing the rest of the text", () => {
    expect(parseSnippet("before «» after")).toEqual([
      { text: "before ", highlight: false },
      { text: " after", highlight: false },
    ]);
  });

  it("handles empty input and unclosed markers gracefully", () => {
    expect(parseSnippet("")).toEqual([]);
    expect(parseSnippet("broken «marker")).toEqual([
      { text: "broken «marker", highlight: false },
    ]);
  });
});
