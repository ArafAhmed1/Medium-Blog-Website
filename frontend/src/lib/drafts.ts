export const NEW_DRAFT_STORAGE_KEY = "inkwell:draft:new";

export interface StoryDraft {
  title: string;
  content: string;
  excerpt: string;
  coverImage: string;
  tags: string[];
  savedAt: string;
}

type DraftFields = Omit<StoryDraft, "savedAt">;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Defensively parses a stored draft; anything malformed is treated as absent. */
export function parseLocalDraft(raw: string | null): StoryDraft | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const { title, content, excerpt, coverImage, tags, savedAt } = parsed;
  if (
    typeof title !== "string" ||
    typeof content !== "string" ||
    typeof excerpt !== "string" ||
    typeof coverImage !== "string" ||
    typeof savedAt !== "string" ||
    Number.isNaN(Date.parse(savedAt)) ||
    !Array.isArray(tags) ||
    !tags.every((tag) => typeof tag === "string")
  ) {
    return null;
  }
  return { title, content, excerpt, coverImage, tags: [...tags], savedAt };
}

export function hasDraftContent(draft: Pick<StoryDraft, "title" | "content">): boolean {
  return draft.title.trim().length > 0 || draft.content.trim().length > 0;
}

function defaultStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    // Safari private mode and hardened browser profiles can throw on access.
    return null;
  }
}

export function readLocalDraft(storage: Storage | null = defaultStorage()): StoryDraft | null {
  if (!storage) return null;
  try {
    return parseLocalDraft(storage.getItem(NEW_DRAFT_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Persists a draft locally. Returns the stored draft, or null if storage failed. */
export function writeLocalDraft(
  fields: DraftFields,
  storage: Storage | null = defaultStorage(),
): StoryDraft | null {
  if (!storage) return null;
  const draft: StoryDraft = { ...fields, savedAt: new Date().toISOString() };
  try {
    storage.setItem(NEW_DRAFT_STORAGE_KEY, JSON.stringify(draft));
    return draft;
  } catch {
    // Quota exceeded or storage disabled — autosave is best-effort.
    return null;
  }
}

export function clearLocalDraft(storage: Storage | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(NEW_DRAFT_STORAGE_KEY);
  } catch {
    // Nothing to do.
  }
}
