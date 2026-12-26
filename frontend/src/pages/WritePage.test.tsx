import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { SessionUser } from "@inkwell/common";
import { AuthContext } from "../context/auth-context";
import { uploadImage } from "../lib/api";
import { NEW_DRAFT_STORAGE_KEY, writeLocalDraft } from "../lib/drafts";
import { usePost } from "../lib/queries";
import { apiCalls, apiMock, resetApiMock } from "../test/apiMock";
import { makePostDetail, testUser } from "../test/fixtures";
import { WritePage } from "./WritePage";

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, api: vi.fn(), uploadImage: vi.fn() };
});

vi.mock("../lib/queries", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/queries")>();
  return { ...actual, usePost: vi.fn() };
});

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

function LocationDisplay() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}

function renderEditor({
  initialEntry = "/write",
  user = testUser,
}: { initialEntry?: string; user?: SessionUser } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider
        value={{
          user,
          isLoading: false,
          isAuthenticated: Boolean(user),
          signOut: vi.fn(async () => {}),
        }}
      >
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/write" element={<WritePage />} />
            <Route path="/write/:slug" element={<WritePage />} />
          </Routes>
          <LocationDisplay />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

const pendingPost = {
  isPending: true,
  isError: false,
  error: null,
  data: undefined,
  refetch: vi.fn(),
} as never;

beforeEach(() => {
  apiMock.mockReset();
  vi.mocked(uploadImage).mockReset();
  vi.mocked(usePost).mockReset();
  vi.mocked(usePost).mockReturnValue(pendingPost);
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("WritePage new stories", () => {
  it("offers to restore a local draft from a previous visit", async () => {
    writeLocalDraft({
      title: "Saved locally",
      content: "Recovered body text",
      excerpt: "Short excerpt",
      coverImage: "",
      tags: ["Craft"],
    });
    const user = userEvent.setup();
    renderEditor();

    expect(screen.getByText("Unsaved draft found.")).toBeInTheDocument();
    expect(screen.getByLabelText("Story title")).toHaveValue("");

    await user.click(screen.getByRole("button", { name: "Restore draft" }));

    expect(screen.getByLabelText("Story title")).toHaveValue("Saved locally");
    expect(screen.getByLabelText("Story content")).toHaveValue("Recovered body text");
    expect(screen.getByLabelText("Excerpt")).toHaveValue("Short excerpt");
    expect(screen.getByRole("button", { name: "Remove topic Craft" })).toBeInTheDocument();
    expect(screen.queryByText("Unsaved draft found.")).not.toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith("Local draft restored.");
  });

  it("discards a local draft when asked", async () => {
    writeLocalDraft({
      title: "Throwaway",
      content: "Old body",
      excerpt: "",
      coverImage: "",
      tags: [],
    });
    const user = userEvent.setup();
    renderEditor();

    await user.click(screen.getByRole("button", { name: "Discard" }));

    expect(screen.queryByText("Unsaved draft found.")).not.toBeInTheDocument();
    expect(window.localStorage.getItem(NEW_DRAFT_STORAGE_KEY)).toBeNull();
    expect(screen.getByLabelText("Story title")).toHaveValue("");
  });

  it("backs up a new story on this device while typing", () => {
    vi.useFakeTimers();
    try {
      renderEditor();
      fireEvent.change(screen.getByLabelText("Story title"), {
        target: { value: "Offline draft" },
      });
      fireEvent.change(screen.getByLabelText("Story content"), {
        target: { value: "Body of the draft" },
      });

      expect(window.localStorage.getItem(NEW_DRAFT_STORAGE_KEY)).toBeNull();

      act(() => {
        vi.advanceTimersByTime(750);
      });

      const stored = JSON.parse(
        window.localStorage.getItem(NEW_DRAFT_STORAGE_KEY) ?? "null",
      ) as { title: string; content: string };
      expect(stored.title).toBe("Offline draft");
      expect(stored.content).toBe("Body of the draft");
      expect(screen.getByText("Backed up on this device")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("uploads a cover image and fills the URL field", async () => {
    vi.mocked(uploadImage).mockResolvedValue({
      url: "http://localhost:8787/uploads/cover.png",
      filename: "cover.png",
      contentType: "image/png",
      size: 1234,
    });
    renderEditor();

    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "cover.png", {
      type: "image/png",
    });
    fireEvent.change(screen.getByLabelText("Upload cover image"), {
      target: { files: [file] },
    });

    await waitFor(() => expect(uploadImage).toHaveBeenCalledWith(file));
    await waitFor(() =>
      expect(screen.getByLabelText("Cover image URL")).toHaveValue(
        "http://localhost:8787/uploads/cover.png",
      ),
    );
    expect(
      document.querySelector('img[src="http://localhost:8787/uploads/cover.png"]'),
    ).not.toBeNull();
    expect(toast.success).toHaveBeenCalledWith("Cover image uploaded.");
  });

  it("rejects unsupported cover files before uploading", async () => {
    renderEditor();
    const file = new File(["<svg/>"], "cover.svg", { type: "image/svg+xml" });
    fireEvent.change(screen.getByLabelText("Upload cover image"), {
      target: { files: [file] },
    });

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Upload a PNG, JPEG, WebP, or GIF image."),
    );
    expect(uploadImage).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Cover image URL")).toHaveValue("");
  });

  it("saves a new draft, clears the local backup, and opens the saved story", async () => {
    const draft = makePostDetail({
      slug: "offline-draft",
      title: "Offline draft",
      content: "Body of the draft",
      excerpt: "",
      tags: [],
    });
    resetApiMock({
      "POST /posts": () => ({ post: draft }),
    });
    writeLocalDraft({
      title: "Older backup",
      content: "Old text",
      excerpt: "",
      coverImage: "",
      tags: [],
    });
    renderEditor();

    expect(screen.getByText("Unsaved draft found.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Story title"), {
      target: { value: "Offline draft" },
    });
    fireEvent.change(screen.getByLabelText("Story content"), {
      target: { value: "Body of the draft" },
    });
    // Editing without restoring dismisses the recovery banner.
    expect(screen.queryByText("Unsaved draft found.")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));

    await waitFor(() => expect(apiMock).toHaveBeenCalled());
    const call = apiCalls()[0];
    expect(call?.method).toBe("POST");
    expect(call?.path).toBe("/posts");
    expect(call?.body).toMatchObject({
      title: "Offline draft",
      content: "Body of the draft",
      published: false,
    });

    await waitFor(() =>
      expect(window.localStorage.getItem(NEW_DRAFT_STORAGE_KEY)).toBeNull(),
    );
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent("/write/offline-draft"),
    );
    expect(toast.success).toHaveBeenCalledWith(
      "Draft saved. It's all yours until you publish.",
    );
  });
});

describe("WritePage existing stories", () => {
  it("autosaves edits after a debounce and returns to the saved state", async () => {
    const post = makePostDetail({ title: "Quiet Typography" });
    vi.mocked(usePost).mockReturnValue({
      isPending: false,
      isError: false,
      error: null,
      data: post,
      refetch: vi.fn(),
    } as never);
    resetApiMock({
      [`PUT /posts/${post.slug}`]: (request) => {
        const changes = request.body as Record<string, unknown>;
        return { post: { ...post, ...changes, tags: post.tags } };
      },
    });

    vi.useFakeTimers();
    try {
      renderEditor({ initialEntry: `/write/${post.slug}` });
      const titleInput = screen.getByLabelText("Story title");
      expect(titleInput).toHaveValue("Quiet Typography");
      expect(screen.getByText("All changes saved")).toBeInTheDocument();

      fireEvent.change(titleInput, { target: { value: "Quiet Typography, Revised" } });
      expect(screen.getByText("Unsaved changes")).toBeInTheDocument();

      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(apiCalls()).toHaveLength(0);

      await act(async () => {
        vi.advanceTimersByTime(900);
      });
      await act(async () => {
        vi.advanceTimersByTime(10);
      });

      expect(apiCalls()).toHaveLength(1);
      const call = apiCalls()[0];
      expect(call?.method).toBe("PUT");
      expect(call?.path).toBe(`/posts/${post.slug}`);
      expect(call?.body).toMatchObject({
        title: "Quiet Typography, Revised",
        content: post.content,
        published: false,
      });
      expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();
      expect(screen.getByText("All changes saved")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
