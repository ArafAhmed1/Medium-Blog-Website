import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { SessionInfo } from "@inkwell/common";
import { AuthContext } from "../context/auth-context";
import { ApiError } from "../lib/api";
import { apiCalls, apiMock } from "../test/apiMock";
import { makeSession, testUser } from "../test/fixtures";
import { SecuritySettings } from "./SecuritySettings";

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, api: vi.fn() };
});

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

interface SecurityStore {
  sessions: SessionInfo[];
  onPasswordChange?: (body: unknown) => unknown;
}

function defaultSessions(): SessionInfo[] {
  return [
    makeSession({ id: "session-1", current: true }),
    makeSession({
      id: "session-2",
      current: false,
      userAgent: IPHONE_UA,
      ip: "203.0.113.7",
      createdAt: "2026-01-20T10:00:00.000Z",
    }),
  ];
}

function wireApi(store: SecurityStore): void {
  apiMock.mockReset();
  apiMock.mockImplementation(async (path, options) => {
    const method = options?.method ?? "GET";
    if (method === "GET" && path === "/auth/sessions") {
      return { data: store.sessions } as never;
    }
    if (method === "DELETE" && path.startsWith("/auth/sessions/")) {
      const id = path.split("/").pop();
      store.sessions = store.sessions.filter((session) => session.id !== id);
      return undefined as never;
    }
    if (method === "POST" && path === "/auth/sessions/revoke-others") {
      const revoked = store.sessions.filter((session) => !session.current).length;
      store.sessions = store.sessions.filter((session) => session.current);
      return { revoked } as never;
    }
    if (method === "POST" && path === "/auth/change-password") {
      if (!store.onPasswordChange) throw new Error("Unexpected password change");
      return (await store.onPasswordChange(options?.body)) as never;
    }
    throw new Error(`Unexpected API call: ${method} ${path}`);
  });
}

function renderSettings() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const signOut = vi.fn(async () => {});
  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider
        value={{ user: testUser, isLoading: false, isAuthenticated: true, signOut }}
      >
        <MemoryRouter initialEntries={["/settings"]}>
          <SecuritySettings />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { queryClient, signOut };
}

async function fillPasswordForm(
  user: ReturnType<typeof userEvent.setup>,
  values: { current: string; next: string; confirm: string },
): Promise<void> {
  const current = screen.getByLabelText("Current password");
  const next = screen.getByLabelText("New password");
  const confirm = screen.getByLabelText("Confirm new password");
  await user.clear(current);
  await user.type(current, values.current);
  await user.clear(next);
  await user.type(next, values.next);
  await user.clear(confirm);
  await user.type(confirm, values.confirm);
}

beforeEach(() => {
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.info).mockClear();
});

describe("SecuritySettings", () => {
  it("lists active sessions and marks the current device", async () => {
    wireApi({ sessions: defaultSessions() });
    renderSettings();

    expect(await screen.findByText("Chrome on Windows")).toBeInTheDocument();
    expect(screen.getByText("Safari on iOS")).toBeInTheDocument();
    expect(screen.getByText("This device")).toBeInTheDocument();
    expect(screen.getByText("IP 203.0.113.7")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Revoke" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Password" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Active sessions" })).toBeInTheDocument();
  });

  it("revokes another session", async () => {
    const store: SecurityStore = { sessions: defaultSessions() };
    wireApi(store);
    const user = userEvent.setup();
    renderSettings();

    await user.click(await screen.findByRole("button", { name: "Revoke" }));

    await waitFor(() => {
      expect(
        apiCalls().some(
          (call) => call.method === "DELETE" && call.path === "/auth/sessions/session-2",
        ),
      ).toBe(true);
    });
    await waitFor(() => {
      expect(screen.queryByText("Safari on iOS")).not.toBeInTheDocument();
    });
    expect(screen.getByText("Chrome on Windows")).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith("Session signed out.");
  });

  it("signs out other sessions after confirmation", async () => {
    const store: SecurityStore = { sessions: defaultSessions() };
    wireApi(store);
    const user = userEvent.setup();
    renderSettings();

    await screen.findByText("Safari on iOS");
    await user.click(screen.getByRole("button", { name: "Sign out other sessions" }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Sign out other devices?");
    expect(dialog).toHaveTextContent("1 other active session");

    await user.click(screen.getByRole("button", { name: "Sign out others" }));

    await waitFor(() => {
      expect(
        apiCalls().some(
          (call) => call.method === "POST" && call.path === "/auth/sessions/revoke-others",
        ),
      ).toBe(true);
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.queryByText("Safari on iOS")).not.toBeInTheDocument();
    });
    expect(screen.getByText("Chrome on Windows")).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith("Signed out 1 other session.");
    expect(
      screen.getByRole("button", { name: "Sign out other sessions" }),
    ).toBeDisabled();
  });

  it("signs out the current device from its session row", async () => {
    wireApi({ sessions: defaultSessions() });
    const user = userEvent.setup();
    const { signOut } = renderSettings();

    await screen.findByText("Chrome on Windows");
    await user.click(screen.getByRole("button", { name: "Sign out" }));

    await waitFor(() => {
      expect(signOut).toHaveBeenCalledTimes(1);
    });
    expect(toast.success).toHaveBeenCalledWith("Signed out. See you soon.");
  });

  it("validates mismatched passwords on the client without calling the API", async () => {
    const store: SecurityStore = { sessions: defaultSessions() };
    wireApi(store);
    const user = userEvent.setup();
    renderSettings();

    await fillPasswordForm(user, {
      current: "old-password",
      next: "new-password-1",
      confirm: "different-password",
    });
    await user.click(screen.getByRole("button", { name: "Update password" }));

    expect(await screen.findByText("Passwords don't match.")).toBeInTheDocument();
    expect(
      apiCalls().some((call) => call.path === "/auth/change-password"),
    ).toBe(false);
  });

  it("surfaces an invalid current password error from the API", async () => {
    const store: SecurityStore = {
      sessions: defaultSessions(),
      onPasswordChange: () => {
        throw new ApiError(422, "INVALID_CURRENT_PASSWORD", "Current password is incorrect.");
      },
    };
    wireApi(store);
    const user = userEvent.setup();
    renderSettings();

    await fillPasswordForm(user, {
      current: "wrong-password",
      next: "new-password-1",
      confirm: "new-password-1",
    });
    await user.click(screen.getByRole("button", { name: "Update password" }));

    expect(await screen.findByText("Current password is incorrect.")).toBeInTheDocument();
    expect(screen.getByLabelText("New password")).toHaveValue("new-password-1");
  });

  it("changes the password, clears the form, and reports revoked sessions", async () => {
    const store: SecurityStore = {
      sessions: defaultSessions(),
      onPasswordChange: () => ({ changed: true, revokedOtherSessions: 2 }),
    };
    wireApi(store);
    const user = userEvent.setup();
    renderSettings();

    await fillPasswordForm(user, {
      current: "old-password",
      next: "new-password-1",
      confirm: "new-password-1",
    });
    await user.click(screen.getByRole("button", { name: "Update password" }));

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith(
        "Password updated. Signed out 2 other sessions.",
      );
    });
    const call = apiCalls().find((entry) => entry.path === "/auth/change-password");
    expect(call?.method).toBe("POST");
    expect(call?.body).toEqual({
      currentPassword: "old-password",
      newPassword: "new-password-1",
    });
    await waitFor(() => {
      expect(screen.getByLabelText("Current password")).toHaveValue("");
    });
    expect(screen.getByLabelText("New password")).toHaveValue("");
    expect(screen.getByLabelText("Confirm new password")).toHaveValue("");
  });
});
