import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { NotificationItem, SessionUser } from "@inkwell/common";
import { AuthContext } from "../context/auth-context";
import { apiCalls, apiMock } from "../test/apiMock";
import { makeNotification, testUser } from "../test/fixtures";
import { NotificationBell } from "./NotificationBell";

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, api: vi.fn() };
});

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

interface NotificationStore {
  items: NotificationItem[];
  unread: number;
}

const priya = {
  id: "user-3",
  name: "Priya Nair",
  username: "priya_nair",
  bio: "Product designer.",
  avatarUrl: null,
};

function makeStore(items: NotificationItem[]): NotificationStore {
  return { items, unread: items.filter((item) => !item.read).length };
}

/** In-memory notifications API: count, preview, single read, and read-all. */
function wireNotificationApi(store: NotificationStore): void {
  apiMock.mockImplementation(async (path, options) => {
    const method = options?.method ?? "GET";
    if (method === "GET" && path === "/notifications/unread-count") {
      return { unreadCount: store.unread } as never;
    }
    if (method === "GET" && path.startsWith("/notifications?")) {
      return {
        data: store.items,
        meta: {
          page: 1,
          limit: 6,
          total: store.items.length,
          totalPages: 1,
          hasMore: false,
        },
        unreadCount: store.unread,
      } as never;
    }
    if (method === "POST" && path === "/notifications/read-all") {
      const updated = store.unread;
      store.items = store.items.map((item) => ({ ...item, read: true }));
      store.unread = 0;
      return { updated, unreadCount: 0 } as never;
    }
    const readMatch = /^\/notifications\/([^/]+)\/read$/.exec(path);
    if (method === "POST" && readMatch) {
      const id = readMatch[1];
      const target = store.items.find((item) => item.id === id);
      if (target && !target.read) store.unread = Math.max(0, store.unread - 1);
      store.items = store.items.map((item) => (item.id === id ? { ...item, read: true } : item));
      return { unreadCount: store.unread } as never;
    }
    throw new Error(`Unexpected API call: ${method} ${path}`);
  });
}

function LocationDisplay() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}

function renderBell(user: SessionUser | null, onOpen?: () => void) {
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
        <MemoryRouter initialEntries={["/"]}>
          <NotificationBell onOpen={onOpen} />
          <LocationDisplay />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiMock.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("NotificationBell", () => {
  it("renders nothing for signed-out readers", () => {
    renderBell(null);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(apiMock).not.toHaveBeenCalled();
  });

  it("shows the unread badge and opens a preview of recent activity", async () => {
    const store = makeStore([
      makeNotification({ id: "notif-1", type: "LIKE", read: false }),
      makeNotification({
        id: "notif-2",
        type: "FOLLOW",
        read: true,
        post: null,
        actor: priya,
      }),
    ]);
    wireNotificationApi(store);
    const user = userEvent.setup();
    const onOpen = vi.fn();
    renderBell(testUser, onOpen);

    const bell = await screen.findByRole("button", { name: "Notifications (1 unread)" });
    expect(bell).toHaveTextContent("1");

    await user.click(bell);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("menu", { name: "Recent notifications" })).toBeInTheDocument();
    expect(await screen.findByText(/liked your story/)).toBeInTheDocument();
    expect(screen.getByText(/Quiet Typography/)).toBeInTheDocument();
    expect(screen.getByText(/started following you/)).toBeInTheDocument();
    expect(screen.getAllByText("1 unread").length).toBeGreaterThan(0);

    fireEvent.mouseDown(document.body);
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });
  });

  it("marks a notification read and navigates to its story when clicked", async () => {
    const store = makeStore([
      makeNotification({ id: "notif-1", type: "LIKE", read: false }),
      makeNotification({ id: "notif-2", type: "COMMENT", read: false, actor: priya }),
    ]);
    wireNotificationApi(store);
    const user = userEvent.setup();
    renderBell(testUser);

    const bell = await screen.findByRole("button", { name: "Notifications (2 unread)" });
    await user.click(bell);
    await screen.findByRole("menu", { name: "Recent notifications" });

    await user.click(screen.getByRole("button", { name: /Jonas Weber liked your story/ }));

    await waitFor(() => {
      expect(apiCalls().some((call) => call.method === "POST" && call.path === "/notifications/notif-1/read")).toBe(true);
    });
    expect(screen.getByTestId("location")).toHaveTextContent("/blog/quiet-typography");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Notifications (1 unread)" })).toBeInTheDocument();
    });
  });

  it("marks every notification as read from the dropdown", async () => {
    const store = makeStore([
      makeNotification({ id: "notif-1", read: false }),
      makeNotification({ id: "notif-2", type: "COMMENT", read: false, actor: priya }),
    ]);
    wireNotificationApi(store);
    const user = userEvent.setup();
    renderBell(testUser);

    await user.click(await screen.findByRole("button", { name: "Notifications (2 unread)" }));
    await screen.findByRole("menu", { name: "Recent notifications" });
    await user.click(screen.getByRole("button", { name: "Mark all read" }));

    await waitFor(() => {
      expect(apiCalls().some((call) => call.method === "POST" && call.path === "/notifications/read-all")).toBe(true);
    });
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("All caught up.");
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Notifications" })).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.queryByText("New")).not.toBeInTheDocument();
    });
  });

  it("shows a calm empty state when there is nothing yet", async () => {
    wireNotificationApi(makeStore([]));
    const user = userEvent.setup();
    renderBell(testUser);

    const bell = await screen.findByRole("button", { name: "Notifications" });
    await user.click(bell);

    expect(await screen.findByText("Quiet in here for now.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark all read" })).toBeDisabled();
  });
});
