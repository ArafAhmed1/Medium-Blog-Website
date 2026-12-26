import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchResponse, SessionUser } from "@inkwell/common";
import { AuthContext, type AuthContextValue } from "../context/auth-context";
import { useTrendingTags } from "../lib/queries";
import { apiCalls, apiMock } from "../test/apiMock";
import { otherAuthor, testUser } from "../test/fixtures";
import { CommandPalette } from "./CommandPalette";

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, api: vi.fn() };
});

vi.mock("../lib/queries", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/queries")>();
  return { ...actual, useTrendingTags: vi.fn() };
});

function makeSearchResponse(overrides: Partial<SearchResponse> = {}): SearchResponse {
  return {
    query: "type",
    tookMs: 7,
    posts: [
      {
        id: "post-9",
        slug: "designing-calm-interfaces",
        title: "Designing calm interfaces",
        excerpt: "Why type matters",
        snippet: "Why «type» matters more than you think",
        coverImage: null,
        published: true,
        publishedAt: "2026-03-01T10:00:00.000Z",
        createdAt: "2026-03-01T09:00:00.000Z",
        updatedAt: "2026-03-01T10:00:00.000Z",
        readingTime: 4,
        author: { ...otherAuthor },
        tags: [{ name: "Design", slug: "design" }],
        stats: { likes: 3, comments: 1, views: 40 },
        viewer: { liked: false, bookmarked: false },
      },
    ],
    people: [{ ...otherAuthor, stats: { followers: 12, posts: 4 } }],
    tags: [{ name: "Typography", slug: "typography", count: 3 }],
    ...overrides,
  };
}

function authValue(user: SessionUser | null): AuthContextValue {
  return {
    user,
    isLoading: false,
    isAuthenticated: Boolean(user),
    signOut: vi.fn(async () => {}),
  };
}

function LocationDisplay() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}

interface RenderOptions {
  open?: boolean;
  user?: SessionUser | null;
  onOpen?: () => void;
  onClose?: () => void;
}

function renderPalette({
  open = true,
  user = testUser,
  onOpen = vi.fn(),
  onClose = vi.fn(),
}: RenderOptions = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={authValue(user)}>
        <MemoryRouter initialEntries={["/"]}>
          <CommandPalette open={open} onOpen={onOpen} onClose={onClose} />
          <LocationDisplay />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { onOpen, onClose, queryClient };
}

/** Answers every search request with results echoing the requested query. */
function wireSearch(
  respond: (query: string) => SearchResponse = (query) => makeSearchResponse({ query }),
) {
  apiMock.mockImplementation(async (path: string) => {
    const query = new URLSearchParams(path.split("?")[1] ?? "").get("q") ?? "";
    return respond(query) as never;
  });
}

beforeEach(() => {
  apiMock.mockReset();
  vi.mocked(useTrendingTags).mockReturnValue([] as never);
});

describe("CommandPalette", () => {
  it("stays hidden while closed and opens with Ctrl/Cmd+K", () => {
    const { onOpen } = renderPalette({ open: false });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    fireEvent.keyDown(window, { key: "K", metaKey: true });
    expect(onOpen).toHaveBeenCalledTimes(2);

    // Alt/Ctrl+Alt+K is not ours to hijack.
    fireEvent.keyDown(window, { key: "k", ctrlKey: true, altKey: true });
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("closes on Ctrl/Cmd+K and Escape while open", () => {
    const { onClose } = renderPalette();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("offers quick navigation and trending topics while the input is empty", () => {
    vi.mocked(useTrendingTags).mockReturnValue({
      data: [{ name: "Design", slug: "design", count: 4 }],
    } as never);
    renderPalette();

    expect(screen.getByRole("dialog", { name: "Search Inkwell" })).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toHaveFocus();
    expect(screen.getByRole("option", { name: /Home feed/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Write a story/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Notifications/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Design/ })).toHaveTextContent("4 stories");
    expect(useTrendingTags).toHaveBeenCalledWith(6, true);
    expect(apiMock).not.toHaveBeenCalled();
  });

  it("hides signed-in shortcuts for guests", () => {
    renderPalette({ user: null });
    expect(screen.getByRole("option", { name: /Home feed/ })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Write a story/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Notifications/ })).not.toBeInTheDocument();
  });

  it("searches with a debounce, groups results, highlights snippets, and opens a hit", async () => {
    wireSearch();
    const user = userEvent.setup();
    const { onClose } = renderPalette();

    await user.type(screen.getByRole("combobox"), "type");

    await waitFor(() => expect(apiMock).toHaveBeenCalled());
    expect(apiCalls()[0]?.path).toBe("/search?q=type&limit=6");

    expect(await screen.findByText("Stories")).toBeInTheDocument();
    expect(screen.getByText("Writers")).toBeInTheDocument();
    expect(screen.getByText("Topics")).toBeInTheDocument();
    expect(screen.getByText("More")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Designing calm interfaces/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /@jonas_weber/ })).toHaveTextContent("12 followers");
    expect(screen.getByRole("option", { name: /Typography/ })).toHaveTextContent("3 stories");
    expect(screen.getByText("type", { selector: "mark" })).toBeInTheDocument();
    expect(screen.getByText("Found in 7 ms")).toBeInTheDocument();

    await user.keyboard("{Enter}");
    expect(screen.getByTestId("location")).toHaveTextContent("/blog/designing-calm-interfaces");
    expect(onClose).toHaveBeenCalled();
  });

  it("navigates results with arrow keys and tracks the active option", async () => {
    wireSearch();
    const user = userEvent.setup();
    renderPalette();
    const input = screen.getByRole("combobox");
    await user.type(input, "type");

    const story = await screen.findByRole("option", { name: /Designing calm interfaces/ });
    const person = screen.getByRole("option", { name: /@jonas_weber/ });
    const fullSearch = screen.getByRole("option", { name: /See all results for “type”/ });

    expect(story).toHaveAttribute("aria-selected", "true");
    expect(input).toHaveAttribute("aria-activedescendant", "command-option-post-post-9");

    await user.keyboard("{ArrowDown}");
    expect(person).toHaveAttribute("aria-selected", "true");
    expect(story).toHaveAttribute("aria-selected", "false");
    expect(input).toHaveAttribute("aria-activedescendant", "command-option-person-user-2");

    // Wrapping backwards from the first item jumps to the last action.
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(fullSearch).toHaveAttribute("aria-selected", "true");

    await user.keyboard("{Enter}");
    expect(screen.getByTestId("location")).toHaveTextContent("/?q=type");
  });

  it("shows an empty state when nothing matches", async () => {
    wireSearch((query) => makeSearchResponse({ query, posts: [], people: [], tags: [] }));
    const user = userEvent.setup();
    renderPalette();

    await user.type(screen.getByRole("combobox"), "zzz");
    expect(await screen.findByText(/No matches for “zzz”/)).toBeInTheDocument();
  });

  it("sends the trimmed query to the full search page from the footer action", async () => {
    apiMock.mockImplementation(() => new Promise<never>(() => {}));
    const user = userEvent.setup();
    const { onClose } = renderPalette();

    await user.type(screen.getByRole("combobox"), "  design  ");
    await user.click(screen.getByRole("button", { name: /Full search for “design”/ }));

    expect(screen.getByTestId("location")).toHaveTextContent("/?q=design");
    expect(onClose).toHaveBeenCalled();
  });
});
