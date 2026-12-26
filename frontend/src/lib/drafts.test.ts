import { describe, expect, it } from "vitest";
import {
  NEW_DRAFT_STORAGE_KEY,
  clearLocalDraft,
  hasDraftContent,
  parseLocalDraft,
  readLocalDraft,
  writeLocalDraft,
} from "./drafts";

function memoryStorage(options: { failWrites?: boolean } = {}): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => Array.from(data.keys())[index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      if (options.failWrites) throw new DOMException("QuotaExceededError");
      data.set(key, value);
    },
  };
}

const draftFields = {
  title: "The quiet power of constraints",
  content: "## Less, but better\n\nA short draft.",
  excerpt: "Less, but better.",
  coverImage: "",
  tags: ["Design", "Craft"],
};

describe("parseLocalDraft", () => {
  it("parses a complete draft", () => {
    const raw = JSON.stringify({ ...draftFields, savedAt: "2026-05-01T12:00:00.000Z" });
    expect(parseLocalDraft(raw)).toEqual({
      ...draftFields,
      savedAt: "2026-05-01T12:00:00.000Z",
    });
  });

  it("rejects missing, malformed, or incomplete payloads", () => {
    expect(parseLocalDraft(null)).toBeNull();
    expect(parseLocalDraft("not json")).toBeNull();
    expect(parseLocalDraft("null")).toBeNull();
    expect(parseLocalDraft("[]")).toBeNull();
    expect(parseLocalDraft(JSON.stringify({ ...draftFields }))).toBeNull();
    expect(
      parseLocalDraft(JSON.stringify({ ...draftFields, savedAt: "not-a-date" })),
    ).toBeNull();
    expect(
      parseLocalDraft(
        JSON.stringify({ ...draftFields, savedAt: "2026-05-01T12:00:00.000Z", tags: [1, 2] }),
      ),
    ).toBeNull();
    expect(
      parseLocalDraft(JSON.stringify({ ...draftFields, title: 42, savedAt: "2026-05-01T12:00:00.000Z" })),
    ).toBeNull();
  });
});

describe("hasDraftContent", () => {
  it("requires a non-blank title or body", () => {
    expect(hasDraftContent({ title: "", content: "" })).toBe(false);
    expect(hasDraftContent({ title: "   ", content: "\n\t" })).toBe(false);
    expect(hasDraftContent({ title: "Hello", content: "" })).toBe(true);
    expect(hasDraftContent({ title: "", content: "Body" })).toBe(true);
  });
});

describe("local draft storage", () => {
  it("writes, reads, and clears a draft round-trip", () => {
    const storage = memoryStorage();
    const saved = writeLocalDraft(draftFields, storage);
    expect(saved).not.toBeNull();
    expect(Number.isNaN(Date.parse(saved!.savedAt))).toBe(false);
    expect(storage.getItem(NEW_DRAFT_STORAGE_KEY)).toContain("constraints");
    expect(readLocalDraft(storage)).toEqual(saved);

    clearLocalDraft(storage);
    expect(readLocalDraft(storage)).toBeNull();
  });

  it("degrades gracefully when storage throws", () => {
    const failing = memoryStorage({ failWrites: true });
    expect(writeLocalDraft(draftFields, failing)).toBeNull();

    const hostile: Storage = {
      ...memoryStorage(),
      getItem: () => {
        throw new Error("denied");
      },
    };
    expect(readLocalDraft(hostile)).toBeNull();
    expect(() => clearLocalDraft(hostile)).not.toThrow();
    expect(writeLocalDraft(draftFields, null)).toBeNull();
    expect(readLocalDraft(null)).toBeNull();
  });
});
