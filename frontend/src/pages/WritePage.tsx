import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  createPostInput,
  tagSchema,
  type CreatePostInput,
  type PostDetail,
} from "@inkwell/common";
import {
  ArrowLeft,
  Bold,
  Check,
  Code2,
  Eye,
  EyeOff,
  Hash,
  Heading2,
  History,
  Italic,
  Link2,
  List,
  LoaderCircle,
  PenLine,
  Quote,
  Send,
  Settings2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../context/auth-context";
import { api, ApiError, errorMessage, uploadImage } from "../lib/api";
import {
  clearLocalDraft,
  hasDraftContent,
  readLocalDraft,
  writeLocalDraft,
  type StoryDraft,
} from "../lib/drafts";
import { excerptFromMarkdown, wordCount } from "../lib/format";
import { queryKeys, usePost } from "../lib/queries";
import { IMAGE_ACCEPT_ATTRIBUTE, validateImageFile } from "../lib/uploads";
import { usePageTitle } from "../hooks/usePageTitle";
import { CoverImage } from "../components/CoverImage";
import { Markdown } from "../components/Markdown";
import { ErrorState } from "../components/FeedStates";
import { buttonClass, inputClass, labelClass } from "../components/ui/buttonStyles";

const MAX_TAGS = 5;
/** Debounce before pushing edits on an existing story to the API. */
const AUTOSAVE_DELAY_MS = 1800;
/** Debounce before mirroring a brand-new story to localStorage. */
const LOCAL_BACKUP_DELAY_MS = 700;

function EditorSkeleton() {
  return (
    <div>
      <div className="border-b border-line">
        <div className="container-ink flex h-[68px] items-center justify-between">
          <div className="skeleton h-5 w-24 rounded-full" />
          <div className="flex gap-2">
            <div className="skeleton h-9 w-28 rounded-full" />
            <div className="skeleton h-9 w-24 rounded-full" />
          </div>
        </div>
      </div>
      <div className="container-ink grid gap-10 py-10 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="mx-auto w-full max-w-3xl">
          <div className="skeleton h-12 w-3/4 rounded-xl" />
          <div className="skeleton mt-4 h-5 w-48 rounded-full" />
          <div className="skeleton mt-8 h-[420px] w-full rounded-[28px]" />
        </div>
        <div className="space-y-4">
          <div className="skeleton h-44 w-full rounded-3xl" />
          <div className="skeleton h-32 w-full rounded-3xl" />
        </div>
      </div>
    </div>
  );
}

function AccessDenied() {
  return (
    <div className="container-ink flex min-h-[55vh] flex-col items-center justify-center py-16 text-center">
      <span className="eyebrow text-accent-dark">Private draft</span>
      <h1 className="mt-3 max-w-xl font-serif text-4xl font-medium tracking-[-0.03em] text-ink sm:text-5xl">
        This story belongs to another writer.
      </h1>
      <p className="mt-4 max-w-md text-sm leading-relaxed text-ink-soft">
        Only the author can edit a story. Head back to your own desk to keep writing.
      </p>
      <Link to="/dashboard" className={buttonClass("primary", "md", "mt-7")}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to your stories
      </Link>
    </div>
  );
}

function EditStoryLoader({ slug }: { slug: string }) {
  const { user } = useAuth();
  const postQuery = usePost(slug, { retry: false, staleTime: 30_000 });
  usePageTitle(postQuery.data ? `Edit: ${postQuery.data.title}` : "Edit story");

  if (postQuery.isPending) return <EditorSkeleton />;

  if (postQuery.isError) {
    const status = postQuery.error instanceof ApiError ? postQuery.error.status : 0;
    if (status === 404) {
      return (
        <div className="container-ink flex min-h-[55vh] flex-col items-center justify-center py-16 text-center">
          <span className="eyebrow text-accent-dark">Story not found</span>
          <h1 className="mt-3 max-w-xl font-serif text-4xl font-medium tracking-[-0.03em] text-ink sm:text-5xl">
            We couldn&apos;t find that draft.
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-ink-soft">
            It may have been deleted, or the link belongs to someone else&apos;s private draft.
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link to="/dashboard" className={buttonClass("primary", "md")}>
              Back to your stories
            </Link>
            <Link to="/write" className={buttonClass("secondary", "md")}>
              Start a new story
            </Link>
          </div>
        </div>
      );
    }
    return (
      <div className="container-ink py-16">
        <ErrorState
          title="The editor couldn't load this story"
          message={errorMessage(postQuery.error)}
          onRetry={() => void postQuery.refetch()}
        />
      </div>
    );
  }

  if (!postQuery.data) return null;
  if (!user || postQuery.data.author.id !== user.id) return <AccessDenied />;

  return <StoryEditor key={postQuery.data.slug} initialPost={postQuery.data} />;
}

function ToolbarButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className="inline-flex h-9 w-9 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink"
    >
      {children}
    </button>
  );
}

function StoryEditor({ initialPost }: { initialPost?: PostDetail }) {
  const isNew = !initialPost;
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState(initialPost?.title ?? "");
  const [content, setContent] = useState(initialPost?.content ?? "");
  const [excerpt, setExcerpt] = useState(initialPost?.excerpt ?? "");
  const [coverImage, setCoverImage] = useState(initialPost?.coverImage ?? "");
  const [tags, setTags] = useState<string[]>(initialPost?.tags.map((tag) => tag.name) ?? []);
  const [tagInput, setTagInput] = useState("");
  const [tagError, setTagError] = useState<string | null>(null);
  const [published, setPublished] = useState(initialPost?.published ?? false);
  const [dirty, setDirty] = useState(false);
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [saving, setSaving] = useState<"draft" | "publish" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [autosaving, setAutosaving] = useState(false);
  const [autosaveError, setAutosaveError] = useState<string | null>(null);
  const [lastAutosaveAt, setLastAutosaveAt] = useState<string | null>(null);
  const [localSavedAt, setLocalSavedAt] = useState<string | null>(null);
  // A brand-new story may have a local backup from a previous visit. Hold it
  // in state so the writer can choose to restore or discard it.
  const [recoveredDraft, setRecoveredDraft] = useState<StoryDraft | null>(() => {
    if (initialPost) return null;
    const stored = readLocalDraft();
    return stored && hasDraftContent(stored) ? stored : null;
  });

  const contentRef = useRef<HTMLTextAreaElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  // Incremented on every edit; lets a debounced autosave tell whether the
  // story changed while its request was in flight.
  const editVersionRef = useRef(0);
  const autosavePromiseRef = useRef<Promise<void> | null>(null);

  usePageTitle(
    isNew ? "New story" : published ? `Edit: ${title || "Story"}` : `Draft: ${title || "Story"}`,
  );

  function markDirty() {
    editVersionRef.current += 1;
    setDirty(true);
    if (formError) setFormError(null);
    if (autosaveError) setAutosaveError(null);
    if (recoveredDraft) setRecoveredDraft(null);
  }

  useEffect(() => {
    if (!dirty) return;
    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  /* --------------------------- Local draft backup -------------------------- */

  useEffect(() => {
    if (!isNew || recoveredDraft || !dirty) return;
    if (!hasDraftContent({ title, content })) {
      clearLocalDraft();
      setLocalSavedAt(null);
      return;
    }
    const timer = window.setTimeout(() => {
      const stored = writeLocalDraft({ title, content, excerpt, coverImage, tags });
      if (stored) setLocalSavedAt(stored.savedAt);
    }, LOCAL_BACKUP_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [isNew, recoveredDraft, dirty, title, content, excerpt, coverImage, tags]);

  function restoreRecoveredDraft() {
    if (!recoveredDraft) return;
    const draft = recoveredDraft;
    setTitle(draft.title);
    setContent(draft.content);
    setExcerpt(draft.excerpt);
    setCoverImage(draft.coverImage);
    setTags(draft.tags.slice(0, MAX_TAGS));
    setRecoveredDraft(null);
    setLocalSavedAt(draft.savedAt);
    editVersionRef.current += 1;
    setDirty(true);
    toast.success("Local draft restored.");
  }

  function discardRecoveredDraft() {
    clearLocalDraft();
    setRecoveredDraft(null);
    setLocalSavedAt(null);
  }

  async function handleCoverFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || uploadingCover) return;

    const problem = validateImageFile(file);
    if (problem) {
      toast.error(problem);
      return;
    }

    setUploadingCover(true);
    try {
      const uploaded = await uploadImage(file);
      setCoverImage(uploaded.url);
      markDirty();
      toast.success("Cover image uploaded.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setUploadingCover(false);
    }
  }

  /* ----------------------------- Markdown tools ---------------------------- */

  function replaceContent(next: string) {
    setContent(next);
    markDirty();
  }

  function wrapSelection(before: string, after: string, placeholder: string) {
    const element = contentRef.current;
    if (!element) return;
    const start = element.selectionStart;
    const end = element.selectionEnd;
    const selected = content.slice(start, end) || placeholder;
    const next = `${content.slice(0, start)}${before}${selected}${after}${content.slice(end)}`;
    replaceContent(next);
    requestAnimationFrame(() => {
      element.focus();
      element.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  }

  function prefixSelectedLines(prefix: string) {
    const element = contentRef.current;
    if (!element) return;
    const start = element.selectionStart;
    const end = element.selectionEnd;
    const lineStart = content.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
    const nextLineBreak = content.indexOf("\n", end);
    const lineEnd = nextLineBreak === -1 ? content.length : nextLineBreak;
    const block = content.slice(lineStart, lineEnd) || "Text";
    const prefixed = block
      .split("\n")
      .map((line) => `${prefix}${line}`)
      .join("\n");
    const next = `${content.slice(0, lineStart)}${prefixed}${content.slice(lineEnd)}`;
    replaceContent(next);
    const cursorStart = lineStart + prefix.length + (start - lineStart);
    requestAnimationFrame(() => {
      element.focus();
      element.setSelectionRange(cursorStart, lineStart + prefixed.length);
    });
  }

  function handleEditorKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    const modifier = event.metaKey || event.ctrlKey;
    if (modifier && event.key.toLowerCase() === "b") {
      event.preventDefault();
      wrapSelection("**", "**", "bold text");
      return;
    }
    if (modifier && event.key.toLowerCase() === "i") {
      event.preventDefault();
      wrapSelection("*", "*", "italic text");
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      const element = event.currentTarget;
      const start = element.selectionStart;
      const end = element.selectionEnd;
      const next = `${content.slice(0, start)}  ${content.slice(end)}`;
      replaceContent(next);
      requestAnimationFrame(() => {
        element.setSelectionRange(start + 2, start + 2);
      });
    }
  }

  /* --------------------------------- Tags --------------------------------- */

  function addTag(raw: string) {
    const candidates = raw
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (candidates.length === 0) return;

    let next = tags;
    let changed = false;
    for (const candidate of candidates) {
      if (next.length >= MAX_TAGS) {
        setTagError(`You can add up to ${MAX_TAGS} topics.`);
        break;
      }
      const parsed = tagSchema.safeParse(candidate);
      if (!parsed.success) {
        setTagError(parsed.error.issues[0]?.message ?? "That topic doesn't look right.");
        continue;
      }
      const value = parsed.data;
      if (next.some((tag) => tag.toLowerCase() === value.toLowerCase())) continue;
      next = [...next, value];
      changed = true;
    }
    if (changed) {
      setTags(next);
      setTagError(null);
      markDirty();
    }
  }

  function removeTag(tagToRemove: string) {
    setTags((current) => current.filter((tag) => tag !== tagToRemove));
    setTagError(null);
    markDirty();
  }

  function handleTagInputChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;
    if (value.includes(",")) {
      const [first, ...rest] = value.split(",");
      addTag(first ?? "");
      setTagInput(rest.join(",").replace(/^\s+/, ""));
      return;
    }
    setTagInput(value);
  }

  function handleTagKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addTag(tagInput);
      setTagInput("");
      return;
    }
    if (event.key === "Backspace" && tagInput === "" && tags.length > 0) {
      removeTag(tags[tags.length - 1]!);
    }
  }

  /* -------------------------------- Saving -------------------------------- */

  function refreshCaches(slug: string, includePost = true) {
    void queryClient.invalidateQueries({ queryKey: ["posts", "feed"] });
    void queryClient.invalidateQueries({ queryKey: ["profile"] });
    void queryClient.invalidateQueries({ queryKey: ["me", "posts"] });
    void queryClient.invalidateQueries({ queryKey: queryKeys.myStats });
    void queryClient.invalidateQueries({ queryKey: queryKeys.trendingTags });
    if (includePost) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.post(slug) });
    }
  }

  async function save(shouldPublish: boolean) {
    if (saving) return;
    setFormError(null);

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      const message = "Give your story a title before saving.";
      setFormError(message);
      toast.error(message);
      titleRef.current?.focus();
      return;
    }
    if (shouldPublish && cleanTitle.length < 3) {
      const message = "Published stories need a title of at least 3 characters.";
      setFormError(message);
      toast.error(message);
      titleRef.current?.focus();
      return;
    }
    if (shouldPublish && content.trim().length < 20) {
      const message = "Your story needs at least 20 characters of content before it can be published.";
      setFormError(message);
      toast.error(message);
      contentRef.current?.focus();
      return;
    }
    if (tagInput.trim()) {
      addTag(tagInput);
      setTagInput("");
    }

    const payload: CreatePostInput = {
      title: cleanTitle,
      content,
      excerpt: excerpt.trim(),
      coverImage: coverImage.trim(),
      tags: tags.slice(0, MAX_TAGS),
      published: shouldPublish,
    };
    if (!createPostInput.safeParse(payload).success) {
      setFormError("Some story details need another look before saving.");
      return;
    }

    setSaving(shouldPublish ? "publish" : "draft");
    try {
      // Let an in-flight autosave finish first so the manual save is always
      // the last write to reach the API (and can't be overwritten by it).
      if (autosavePromiseRef.current) {
        await autosavePromiseRef.current;
      }
      const response = initialPost
        ? await api<{ post: PostDetail }>(`/posts/${initialPost.slug}`, {
            method: "PUT",
            body: payload,
          })
        : await api<{ post: PostDetail }>("/posts", { method: "POST", body: payload });
      const result = response.post;

      setPublished(result.published);
      setDirty(false);
      setAutosaveError(null);
      setRecoveredDraft(null);
      if (isNew) {
        clearLocalDraft();
        setLocalSavedAt(null);
      }
      setTags(result.tags.map((tag) => tag.name));
      queryClient.setQueryData(queryKeys.post(result.slug), result);
      refreshCaches(result.slug);
      void queryClient.invalidateQueries({ queryKey: queryKeys.comments(result.slug) });

      if (result.published) {
        toast.success(
          initialPost?.published ? "Story updated." : "Your story is live. Congratulations!",
        );
        navigate(`/blog/${result.slug}`);
      } else if (!initialPost) {
        toast.success("Draft saved. It's all yours until you publish.");
        navigate(`/write/${result.slug}`, { replace: true });
      } else {
        toast.success(
          initialPost.published ? "Story moved to your drafts." : "Draft saved.",
        );
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        toast.error("Your session expired. Please sign in again to save.");
        navigate(`/signin?next=${encodeURIComponent(initialPost ? `/write/${initialPost.slug}` : "/write")}`);
        return;
      }
      const message = errorMessage(error);
      setFormError(message);
      toast.error(message);
    } finally {
      setSaving(null);
    }
  }

  // Debounced autosave for existing stories. New stories are backed up to
  // localStorage instead (above) until they get a slug from the first save.
  useEffect(() => {
    if (isNew || !initialPost || !dirty || saving !== null || autosaving || autosaveError) {
      return;
    }

    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    if (published && (cleanTitle.length < 3 || content.trim().length < 20)) return;

    const payload: CreatePostInput = {
      title: cleanTitle,
      content,
      excerpt: excerpt.trim(),
      coverImage: coverImage.trim(),
      tags: tags.slice(0, MAX_TAGS),
      published,
    };
    if (!createPostInput.safeParse(payload).success) return;

    const slug = initialPost.slug;
    const versionAtStart = editVersionRef.current;
    const timer = window.setTimeout(() => {
      setAutosaving(true);
      const request = (async () => {
        try {
          const response = await api<{ post: PostDetail }>(`/posts/${slug}`, {
            method: "PUT",
            body: payload,
          });
          const result = response.post;
          queryClient.setQueryData(queryKeys.post(result.slug), result);
          refreshCaches(result.slug, false);
          if (editVersionRef.current === versionAtStart) {
            setDirty(false);
            setPublished(result.published);
            setLastAutosaveAt(new Date().toISOString());
          }
        } catch (error) {
          setAutosaveError(
            error instanceof ApiError && error.status === 401
              ? "Your session expired. Sign in again to keep editing."
              : errorMessage(error),
          );
        } finally {
          autosavePromiseRef.current = null;
          setAutosaving(false);
        }
      })();
      autosavePromiseRef.current = request;
    }, AUTOSAVE_DELAY_MS);

    return () => window.clearTimeout(timer);
    // refreshCaches is recreated per render but only touches stable refs
    // (queryClient) — listing it would just reschedule the timer each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isNew,
    initialPost,
    dirty,
    saving,
    autosaving,
    autosaveError,
    title,
    content,
    excerpt,
    coverImage,
    tags,
    published,
    queryClient,
  ]);

  function handleBack(event: ReactMouseEvent<HTMLAnchorElement>) {
    // A new story with a local backup survives navigation, so no warning.
    if (dirty && !(isNew && localSavedAt)) {
      if (!window.confirm("Leave the editor? Your unsaved changes will be lost.")) {
        event.preventDefault();
      }
    }
  }

  const words = wordCount(content);
  const titleReady = title.trim().length >= 3;
  const bodyReady = content.trim().length >= 20;
  const excerptFallback = excerptFromMarkdown(content, 180);
  const slugForLink = initialPost?.slug;
  const primaryDisabled =
    saving !== null ||
    !titleReady ||
    !bodyReady ||
    (!isNew && !dirty);
  const draftDisabled = saving !== null || !title.trim() || (!isNew && !dirty);
  const statusLabel = published ? "Published" : "Draft";
  const hasLocalBackup = isNew && localSavedAt !== null;
  const saveStatus = saving
    ? "Saving…"
    : autosaving
      ? "Autosaving…"
      : autosaveError
        ? "Autosave paused"
        : dirty
          ? hasLocalBackup
            ? "Backed up on this device"
            : "Unsaved changes"
          : isNew
            ? hasLocalBackup
              ? "Backed up on this device"
              : "Not saved yet"
            : "All changes saved";
  const saveStatusTitle = lastAutosaveAt
    ? `Last autosaved at ${new Date(lastAutosaveAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })}`
    : undefined;

  return (
    <div className="pb-16">
      {/* Editor action bar */}
      <div className="sticky top-[68px] z-30 border-b border-line bg-paper/90 backdrop-blur-xl">
        <div className="container-ink flex h-[68px] items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              to="/dashboard"
              onClick={handleBack}
              className="inline-flex items-center gap-1.5 rounded-full px-2 py-2 text-[13px] font-semibold text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Stories</span>
            </Link>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-[0.1em] ${
                published ? "bg-moss-light text-moss" : "bg-paper-deep text-ink-soft"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${published ? "bg-moss" : "bg-ink-muted"}`}
                aria-hidden="true"
              />
              {statusLabel}
            </span>
            <span
              className="hidden items-center gap-1.5 text-xs text-ink-muted lg:inline-flex"
              title={saveStatusTitle}
              aria-live="polite"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  saving || autosaving
                    ? "animate-pulse bg-gold"
                    : autosaveError
                      ? "bg-accent"
                      : dirty
                        ? "bg-gold"
                        : "bg-moss/70"
                }`}
                aria-hidden="true"
              />
              {saveStatus}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSettingsOpen((open) => !open)}
              aria-expanded={settingsOpen}
              className={buttonClass("ghost", "icon", "lg:hidden")}
              aria-label="Story settings"
              title="Story settings"
            >
              <Settings2 className="h-4 w-4" aria-hidden="true" />
            </button>

            {published ? (
              <>
                <button
                  type="button"
                  onClick={() => void save(false)}
                  disabled={saving !== null || !title.trim()}
                  className={buttonClass("secondary", "sm", "hidden sm:inline-flex")}
                >
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  Unpublish
                </button>
                <button
                  type="button"
                  onClick={() => void save(true)}
                  disabled={primaryDisabled}
                  className={buttonClass("primary", "sm")}
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  {saving === "publish" ? "Updating…" : "Update story"}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void save(false)}
                  disabled={draftDisabled}
                  className={buttonClass("secondary", "sm", "hidden sm:inline-flex")}
                >
                  {saving === "draft" ? "Saving…" : "Save draft"}
                </button>
                <button
                  type="button"
                  onClick={() => void save(true)}
                  disabled={primaryDisabled}
                  className={buttonClass("primary", "sm")}
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  {saving === "publish" ? "Publishing…" : "Publish"}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="container-ink pt-8 lg:pt-10">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-12">
          {/* Main writing column */}
          <div className="mx-auto min-w-0 w-full max-w-3xl">
            {recoveredDraft ? (
              <div
                role="status"
                className="mb-6 flex flex-col gap-3 rounded-2xl border border-gold/40 bg-gold/10 px-4 py-3.5 text-sm text-ink sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-2.5">
                  <History className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
                  <p className="leading-relaxed">
                    <span className="font-semibold">Unsaved draft found.</span> We saved a backup on
                    this device on {new Date(recoveredDraft.savedAt).toLocaleString()} —{" "}
                    <span className="font-medium text-ink-soft">
                      {recoveredDraft.title.trim() || "Untitled draft"}
                    </span>
                    .
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={restoreRecoveredDraft}
                    className={buttonClass("primary", "sm")}
                  >
                    Restore draft
                  </button>
                  <button
                    type="button"
                    onClick={discardRecoveredDraft}
                    className={buttonClass("ghost", "sm")}
                  >
                    Discard
                  </button>
                </div>
              </div>
            ) : null}

            {autosaveError ? (
              <div
                role="alert"
                className="mb-6 flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
              >
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                <span>
                  Autosave paused: {autosaveError} Keep editing to try again, or save manually.
                </span>
              </div>
            ) : null}

            {formError ? (
              <div
                role="alert"
                className="mb-6 flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
              >
                <span className="mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" aria-hidden="true" />
                <span>{formError}</span>
              </div>
            ) : null}

            {coverImage.trim() ? (
              <div className="relative mb-7 overflow-hidden rounded-[26px] shadow-card">
                <CoverImage
                  src={coverImage.trim()}
                  seed={title || "Story"}
                  alt=""
                  className="aspect-[21/9] w-full"
                />
                <button
                  type="button"
                  onClick={() => {
                    setCoverImage("");
                    markDirty();
                  }}
                  className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-ink/75 px-3 py-1.5 text-xs font-semibold text-paper backdrop-blur transition-colors hover:bg-ink"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                  Remove cover
                </button>
              </div>
            ) : null}

            <textarea
              ref={titleRef}
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                markDirty();
              }}
              rows={2}
              maxLength={120}
              placeholder="Title"
              aria-label="Story title"
              className="block w-full resize-none border-0 bg-transparent p-0 font-serif text-[38px] font-medium leading-[1.06] tracking-[-0.035em] text-ink placeholder:text-ink-muted/35 focus:outline-none sm:text-[50px]"
            />

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Hash className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 rounded-full bg-paper-deep py-1.5 pl-3 pr-1.5 text-[13px] font-medium text-ink-soft"
                >
                  {tag}
                  <button
                    type="button"
                    onClick={() => removeTag(tag)}
                    aria-label={`Remove topic ${tag}`}
                    className="flex h-5 w-5 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-ink hover:text-paper"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
              {tags.length < MAX_TAGS ? (
                <input
                  value={tagInput}
                  onChange={handleTagInputChange}
                  onKeyDown={handleTagKeyDown}
                  onBlur={() => {
                    if (tagInput.trim()) {
                      addTag(tagInput);
                      setTagInput("");
                    }
                  }}
                  maxLength={48}
                  aria-label="Add a topic"
                  placeholder={tags.length === 0 ? "Add a topic and press Enter" : "Add another…"}
                  className="min-w-[150px] flex-1 border-0 bg-transparent py-1.5 text-sm text-ink placeholder:text-ink-muted/60 focus:outline-none"
                />
              ) : null}
              <span className="ml-auto text-[11px] font-medium tabular-nums text-ink-muted">
                {tags.length}/{MAX_TAGS}
              </span>
            </div>
            {tagError ? <p className="mt-1.5 text-xs text-accent-dark">{tagError}</p> : null}

            <div className="mt-7 overflow-hidden rounded-[26px] border border-line bg-paper-light shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5 sm:px-6">
                <div className="inline-flex rounded-full bg-paper p-1">
                  <button
                    type="button"
                    onClick={() => setMode("write")}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${
                      mode === "write" ? "bg-ink text-paper" : "text-ink-soft hover:text-ink"
                    }`}
                  >
                    <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
                    Write
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("preview")}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${
                      mode === "preview" ? "bg-ink text-paper" : "text-ink-soft hover:text-ink"
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    Preview
                  </button>
                </div>

                {mode === "write" ? (
                  <div className="flex flex-wrap items-center gap-0.5" role="toolbar" aria-label="Formatting">
                    <ToolbarButton label="Heading" onClick={() => prefixSelectedLines("## ")}>
                      <Heading2 className="h-4 w-4" aria-hidden="true" />
                    </ToolbarButton>
                    <ToolbarButton label="Bold (Ctrl+B)" onClick={() => wrapSelection("**", "**", "bold text")}>
                      <Bold className="h-4 w-4" aria-hidden="true" />
                    </ToolbarButton>
                    <ToolbarButton label="Italic (Ctrl+I)" onClick={() => wrapSelection("*", "*", "italic text")}>
                      <Italic className="h-4 w-4" aria-hidden="true" />
                    </ToolbarButton>
                    <ToolbarButton label="Quote" onClick={() => prefixSelectedLines("> ")}>
                      <Quote className="h-4 w-4" aria-hidden="true" />
                    </ToolbarButton>
                    <ToolbarButton label="Inline code" onClick={() => wrapSelection("`", "`", "code")}>
                      <Code2 className="h-4 w-4" aria-hidden="true" />
                    </ToolbarButton>
                    <ToolbarButton label="Link" onClick={() => wrapSelection("[", "](https://)", "link text")}>
                      <Link2 className="h-4 w-4" aria-hidden="true" />
                    </ToolbarButton>
                    <ToolbarButton label="Bulleted list" onClick={() => prefixSelectedLines("- ")}>
                      <List className="h-4 w-4" aria-hidden="true" />
                    </ToolbarButton>
                  </div>
                ) : (
                  <span className="pr-1 text-xs text-ink-muted">Previewing your story</span>
                )}
              </div>

              {mode === "write" ? (
                <textarea
                  ref={contentRef}
                  value={content}
                  onChange={(event) => replaceContent(event.target.value)}
                  onKeyDown={handleEditorKeyDown}
                  rows={22}
                  spellCheck
                  aria-label="Story content"
                  placeholder="Tell your story…"
                  className="block min-h-[480px] w-full resize-y border-0 bg-transparent px-5 py-6 font-serif text-[19px] leading-[1.75] text-ink placeholder:text-ink-muted/45 focus:outline-none sm:px-10 sm:py-8 sm:text-[20px]"
                />
              ) : (
                <div className="min-h-[480px] px-5 py-7 sm:px-10 sm:py-9">
                  {content.trim() ? (
                    <Markdown content={content} className="editor-preview" />
                  ) : (
                    <div className="flex min-h-[360px] flex-col items-center justify-center text-center">
                      <Eye className="h-6 w-6 text-ink-muted/60" aria-hidden="true" />
                      <p className="mt-3 font-serif text-xl text-ink-muted">
                        Nothing to preview yet.
                      </p>
                      <p className="mt-1 text-sm text-ink-muted">
                        Switch back to Write and put some words down.
                      </p>
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3 text-xs text-ink-muted sm:px-10">
                <span>
                  {words} {words === 1 ? "word" : "words"} · {Math.max(1, Math.ceil(words / 220))} min read
                </span>
                <span className="hidden sm:inline">Markdown supported · Ctrl/⌘ + B for bold</span>
              </div>
            </div>
          </div>

          {/* Settings column */}
          <aside
            className={`${settingsOpen ? "block" : "hidden"} order-first space-y-5 lg:order-last lg:block lg:sticky lg:top-40 lg:self-start`}
            aria-label="Story settings"
          >
            <section className="rounded-3xl border border-line bg-paper-light p-5 shadow-card">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-xl font-semibold tracking-[-0.015em] text-ink">
                  Story settings
                </h2>
                <Settings2 className="h-4 w-4 text-ink-muted" aria-hidden="true" />
              </div>

              <div className="mt-5">
                <div className="flex items-baseline justify-between">
                  <label htmlFor="story-excerpt" className={labelClass}>
                    Excerpt
                  </label>
                  <span className="text-[11px] tabular-nums text-ink-muted">{excerpt.length}/240</span>
                </div>
                <textarea
                  id="story-excerpt"
                  value={excerpt}
                  onChange={(event) => {
                    setExcerpt(event.target.value);
                    markDirty();
                  }}
                  rows={3}
                  maxLength={240}
                  placeholder={excerptFallback || "A short teaser for cards and search…"}
                  className={`${inputClass} resize-none text-sm leading-relaxed`}
                />
                <p className="mt-1.5 text-[11px] leading-relaxed text-ink-muted">
                  Leave blank and we&apos;ll pull the opening line from your story.
                </p>
              </div>

              <div className="mt-5">
                <label htmlFor="story-cover" className={labelClass}>
                  Cover image URL
                </label>
                <input
                  id="story-cover"
                  type="url"
                  value={coverImage}
                  onChange={(event) => {
                    setCoverImage(event.target.value);
                    markDirty();
                  }}
                  placeholder="https://images.unsplash.com/…"
                  className={`${inputClass} text-sm`}
                />
                <input
                  ref={coverInputRef}
                  type="file"
                  accept={IMAGE_ACCEPT_ATTRIBUTE}
                  className="sr-only"
                  tabIndex={-1}
                  aria-label="Upload cover image"
                  onChange={(event) => void handleCoverFile(event)}
                />
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    disabled={uploadingCover}
                    className={buttonClass("secondary", "sm")}
                  >
                    {uploadingCover ? (
                      <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {uploadingCover ? "Uploading…" : "Upload image"}
                  </button>
                  <span className="text-[11px] leading-relaxed text-ink-muted">
                    PNG, JPG, WebP or GIF · 2 MB max
                  </span>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
                  Optional. Without one, Inkwell designs a cover from your title.
                </p>
              </div>
            </section>

            <section className="rounded-3xl border border-line bg-paper-light p-5 shadow-card">
              <h2 className="font-serif text-xl font-semibold tracking-[-0.015em] text-ink">
                Ready to publish?
              </h2>
              <ul className="mt-4 space-y-2.5 text-[13px]">
                <ChecklistItem ok={titleReady} label="A title of at least 3 characters" />
                <ChecklistItem ok={bodyReady} label="At least 20 characters of story" />
                <ChecklistItem ok={tags.length > 0} label="One or more topics (optional)" optional />
              </ul>

              {published && slugForLink ? (
                <div className="mt-5 border-t border-line pt-4">
                  <Link
                    to={`/blog/${slugForLink}`}
                    onClick={handleBack}
                    className={buttonClass("secondary", "sm", "w-full")}
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    View live story
                  </Link>
                  <button
                    type="button"
                    onClick={() => void save(false)}
                    disabled={saving !== null || !title.trim()}
                    className={buttonClass("ghost", "sm", "mt-2 w-full text-accent-dark hover:bg-accent-soft hover:text-accent-dark")}
                  >
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                    Unpublish and move to drafts
                  </button>
                </div>
              ) : (
                <p className="mt-4 border-t border-line pt-4 text-xs leading-relaxed text-ink-muted">
                  Drafts are private to you. Publish whenever it feels ready — you can keep
                  editing after it&apos;s live.
                </p>
              )}
            </section>

            <p className="px-2 text-[11px] leading-relaxed text-ink-muted">
              Changes autosave as you write. New stories are backed up on this device until you
              save or publish them. Use the preview tab to see your story the way readers will.
            </p>
          </aside>
        </div>
      </div>
    </div>
  );
}

function ChecklistItem({
  ok,
  label,
  optional = false,
}: {
  ok: boolean;
  label: string;
  optional?: boolean;
}) {
  return (
    <li className="flex items-start gap-2.5 text-ink-soft">
      <span
        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
          ok ? "bg-moss text-paper" : "border border-line-strong bg-paper text-transparent"
        }`}
      >
        <Check className="h-2.5 w-2.5" strokeWidth={3} aria-hidden="true" />
      </span>
      <span className={ok ? "text-ink" : ""}>
        {label}
        {optional ? <span className="text-ink-muted"> — optional</span> : null}
      </span>
    </li>
  );
}

export function WritePage() {
  const { slug } = useParams<{ slug: string }>();
  if (slug) return <EditStoryLoader slug={slug} />;
  return <StoryEditor />;
}
