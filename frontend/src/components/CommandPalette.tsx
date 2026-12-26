import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { SearchResponse } from "@inkwell/common";
import {
  ArrowRight,
  Bell,
  Bookmark,
  Compass,
  FileText,
  Flame,
  Hash,
  LayoutDashboard,
  LoaderCircle,
  PenLine,
  RefreshCw,
  Search,
  Settings,
  UserRound,
  Users,
} from "lucide-react";
import { useAuth } from "../context/auth-context";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { api, buildQuery, errorMessage } from "../lib/api";
import { readingTimeLabel } from "../lib/format";
import { useTrendingTags } from "../lib/queries";
import { SnippetText } from "./SnippetText";
import { Avatar } from "./ui/Avatar";

interface CommandPaletteProps {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  preview?: string;
  to: string;
  icon: ReactNode;
}

const QUICK_LINKS: PaletteItem[] = [
  { id: "home", group: "Jump to", label: "Home feed", hint: "Latest stories", to: "/", icon: <Compass className="h-4 w-4" aria-hidden="true" /> },
  { id: "trending", group: "Jump to", label: "Trending stories", hint: "Most appreciated this week", to: "/?tab=trending", icon: <Flame className="h-4 w-4" aria-hidden="true" /> },
];

const SIGNED_IN_LINKS: PaletteItem[] = [
  { id: "following", group: "Your desk", label: "Following feed", hint: "Writers you follow", to: "/?tab=following", icon: <Users className="h-4 w-4" aria-hidden="true" /> },
  { id: "write", group: "Your desk", label: "Write a story", hint: "Open a blank draft", to: "/write", icon: <PenLine className="h-4 w-4" aria-hidden="true" /> },
  { id: "stories", group: "Your desk", label: "Your stories", hint: "Drafts and published work", to: "/dashboard", icon: <LayoutDashboard className="h-4 w-4" aria-hidden="true" /> },
  { id: "bookmarks", group: "Your desk", label: "Reading list", hint: "Saved for later", to: "/bookmarks", icon: <Bookmark className="h-4 w-4" aria-hidden="true" /> },
  { id: "notifications", group: "Your desk", label: "Notifications", hint: "Likes, replies, and new posts", to: "/notifications", icon: <Bell className="h-4 w-4" aria-hidden="true" /> },
  { id: "settings", group: "Your desk", label: "Settings", hint: "Profile, password, and sessions", to: "/settings", icon: <Settings className="h-4 w-4" aria-hidden="true" /> },
];

const SEARCH_LIMIT = 6;

/**
 * Cmd/Ctrl+K command palette. Searches stories, writers, and topics through
 * `/api/v1/search` with debounced, prefix-matched full-text search, and doubles
 * as quick navigation when the input is empty.
 */
export function CommandPalette({ open, onOpen, onClose }: CommandPaletteProps) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLLIElement | null>>([]);

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const trimmed = query.trim();
  const debouncedQuery = useDebouncedValue(trimmed, 180);
  const debouncing = trimmed.length > 0 && debouncedQuery !== trimmed;

  const searchQuery = useQuery({
    queryKey: ["search", debouncedQuery],
    queryFn: ({ signal }) =>
      api<SearchResponse>(
        `/search${buildQuery({ q: debouncedQuery, limit: SEARCH_LIMIT })}`,
        { signal },
      ),
    enabled: open && debouncedQuery.length > 0,
    staleTime: 30_000,
  });

  const trendingTags = useTrendingTags(6, open && trimmed.length === 0);

  // Global Cmd/Ctrl+K toggles the palette from anywhere in the app; Escape
  // closes it even after focus has left the search input.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (open) onClose();
        else onOpen();
        return;
      }
      if (open && event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpen, onClose]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  // Start every session with a clean slate.
  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveIndex(0);
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    if (trimmed.length === 0) {
      const links = user ? [...QUICK_LINKS, ...SIGNED_IN_LINKS] : QUICK_LINKS;
      const tags: PaletteItem[] = (trendingTags.data ?? []).map((tag) => ({
        id: `trending-tag-${tag.slug}`,
        group: "Trending topics",
        label: `#${tag.name}`,
        hint: `${tag.count} ${tag.count === 1 ? "story" : "stories"}`,
        to: `/?tag=${tag.slug}`,
        icon: <Hash className="h-4 w-4" aria-hidden="true" />,
      }));
      return [...links, ...tags];
    }

    const data = searchQuery.data;
    if (!data || data.query !== trimmed) return [];
    if (data.posts.length + data.people.length + data.tags.length === 0) return [];

    const stories: PaletteItem[] = data.posts.map((post) => ({
      id: `post-${post.id}`,
      group: "Stories",
      label: post.title,
      hint: `${post.author.name} · ${readingTimeLabel(post.readingTime)}`,
      preview: post.snippet,
      to: `/blog/${post.slug}`,
      icon: <FileText className="h-4 w-4" aria-hidden="true" />,
    }));
    const people: PaletteItem[] = data.people.map((person) => ({
      id: `person-${person.id}`,
      group: "Writers",
      label: person.name,
      hint: `@${person.username} · ${person.stats.followers} ${person.stats.followers === 1 ? "follower" : "followers"}`,
      to: `/profile/${person.username}`,
      icon: <Avatar name={person.name} src={person.avatarUrl} size="xs" />,
    }));
    const topics: PaletteItem[] = data.tags.map((tag) => ({
      id: `tag-${tag.slug}`,
      group: "Topics",
      label: `#${tag.name}`,
      hint: `${tag.count} ${tag.count === 1 ? "story" : "stories"}`,
      to: `/?tag=${tag.slug}`,
      icon: <Hash className="h-4 w-4" aria-hidden="true" />,
    }));

    return [
      ...stories,
      ...people,
      ...topics,
      {
        id: "all-results",
        group: "More",
        label: `See all results for “${trimmed}”`,
        hint: "Open the full search page",
        to: `/?q=${encodeURIComponent(trimmed)}`,
        icon: <Search className="h-4 w-4" aria-hidden="true" />,
      },
    ];
  }, [trimmed, user, trendingTags.data, searchQuery.data]);

  useEffect(() => {
    setActiveIndex(0);
  }, [items]);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[activeIndex]?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, open]);

  const go = useCallback(
    (item: PaletteItem) => {
      onClose();
      navigate(item.to);
    },
    [navigate, onClose],
  );

  const showLoading =
    trimmed.length > 0 &&
    (debouncing || (searchQuery.isPending && searchQuery.fetchStatus !== "idle"));
  const settledData = searchQuery.data?.query === trimmed ? searchQuery.data : undefined;
  const hasResults = Boolean(settledData && items.length > 0);
  const showEmpty = trimmed.length > 0 && !debouncing && !showLoading && settledData && items.length === 0;
  const showError = trimmed.length > 0 && searchQuery.isError && !debouncing;
  const activeItem = items[activeIndex];

  if (!open) return null;

  function handleInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "ArrowDown" && items.length > 0) {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % items.length);
      return;
    }
    if (event.key === "ArrowUp" && items.length > 0) {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + items.length) % items.length);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (activeItem) go(activeItem);
    }
  }

  function submitFullSearch() {
    if (!trimmed) return;
    onClose();
    navigate(`/?q=${encodeURIComponent(trimmed)}`);
  }

  // Group consecutive items sharing a group label.
  const groups: Array<{ name: string; items: Array<{ item: PaletteItem; index: number }> }> = [];
  items.forEach((item, index) => {
    const last = groups[groups.length - 1];
    if (last && last.name === item.group) {
      last.items.push({ item, index });
    } else {
      groups.push({ name: item.group, items: [{ item, index }] });
    }
  });

  const listboxId = "command-palette-results";

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-ink/45 px-4 pb-6 pt-[10vh] backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search Inkwell"
        className="fade-in w-full max-w-xl overflow-hidden rounded-3xl border border-line bg-paper-light shadow-float"
      >
        <div className="flex items-center gap-3 border-b border-line px-5">
          {showLoading ? (
            <LoaderCircle className="h-4 w-4 shrink-0 animate-spin text-ink-muted" aria-hidden="true" />
          ) : (
            <Search className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
            role="combobox"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={activeItem ? `command-option-${activeItem.id}` : undefined}
            aria-label="Search stories, writers, and topics"
            placeholder="Search stories, writers, topics…"
            autoComplete="off"
            spellCheck={false}
            className="h-14 w-full min-w-0 bg-transparent text-[15px] text-ink placeholder:text-ink-muted/70 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="hidden shrink-0 rounded-lg border border-line bg-paper px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-ink-muted transition-colors hover:text-ink sm:inline-flex"
          >
            esc
          </button>
        </div>

        <div id={listboxId} role="listbox" aria-label="Search results" className="max-h-[min(58vh,430px)] overflow-y-auto p-2">
          {groups.map((group) => {
            const headingId = `command-group-${group.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
            return (
              <div key={group.name} role="group" aria-labelledby={headingId} className="pb-1">
                <p id={headingId} className="eyebrow px-3 pb-1.5 pt-3 text-ink-muted">
                  {group.name}
                </p>
                <ul>
                  {group.items.map(({ item, index }) => {
                    const active = index === activeIndex;
                    return (
                      <li
                        key={item.id}
                        id={`command-option-${item.id}`}
                        ref={(element) => {
                          optionRefs.current[index] = element;
                        }}
                        role="option"
                        aria-selected={active}
                        onMouseEnter={() => setActiveIndex(index)}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => go(item)}
                        className={`flex cursor-pointer items-start gap-3 rounded-2xl px-3 py-2.5 transition-colors ${
                          active ? "bg-paper text-ink" : "text-ink-soft"
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl ${
                            active ? "bg-ink text-paper" : "bg-paper-deep text-ink-muted"
                          }`}
                        >
                          {item.icon}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-ink">{item.label}</p>
                          {item.preview ? (
                            <SnippetText
                              text={item.preview}
                              className="mt-0.5 line-clamp-1 text-xs leading-relaxed text-ink-soft"
                            />
                          ) : null}
                          {item.hint ? (
                            <p className="mt-0.5 truncate text-[11px] text-ink-muted">{item.hint}</p>
                          ) : null}
                        </div>
                        <ArrowRight
                          className={`mt-2 h-4 w-4 shrink-0 transition-opacity ${
                            active ? "text-accent opacity-100" : "opacity-0"
                          }`}
                          aria-hidden="true"
                        />
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}

          {showLoading ? (
            <div className="flex items-center gap-2.5 px-3 py-6 text-sm text-ink-muted">
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
              Searching for “{trimmed}”…
            </div>
          ) : null}

          {showError ? (
            <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
              <p className="text-sm text-ink-soft">{errorMessage(searchQuery.error)}</p>
              <button
                type="button"
                onClick={() => void searchQuery.refetch()}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-dark hover:text-accent"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Try again
              </button>
            </div>
          ) : null}

          {showEmpty ? (
            <div className="px-4 py-9 text-center">
              <p className="font-serif text-xl text-ink">No matches for “{trimmed}”</p>
              <p className="mt-1 text-sm text-ink-muted">
                Try a different spelling, a writer&apos;s name, or a broader topic.
              </p>
            </div>
          ) : null}

          {settledData && hasResults ? (
            <p className="px-3 pb-1 pt-2 text-[11px] text-ink-muted">
              Found in {settledData.tookMs} ms
            </p>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line bg-paper/60 px-5 py-2.5 text-[11px] text-ink-muted">
          <span className="hidden items-center gap-3 sm:flex">
            <span>
              <kbd className="kbd">↑</kbd> <kbd className="kbd">↓</kbd> navigate
            </span>
            <span>
              <kbd className="kbd">↵</kbd> open
            </span>
          </span>
          {trimmed ? (
            <button
              type="button"
              onClick={submitFullSearch}
              className="inline-flex items-center gap-1.5 font-semibold text-accent-dark transition-colors hover:text-accent"
            >
              Full search for “{trimmed}”
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <UserRound className="h-3 w-3" aria-hidden="true" />
              Search across stories, writers, and topics
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
