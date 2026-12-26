import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  Bookmark,
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Menu,
  PenLine,
  Search,
  Settings,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../context/auth-context";
import { errorMessage } from "../lib/api";
import { Logo } from "./Logo";
import { NotificationBell } from "./NotificationBell";
import { Avatar } from "./ui/Avatar";
import { buttonClass } from "./ui/buttonStyles";

const IS_MAC =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);

function navLinkClass(active: boolean): string {
  return `rounded-full px-3.5 py-2 text-[13.5px] font-medium transition-colors ${
    active ? "bg-ink text-paper" : "text-ink-soft hover:bg-paper-deep hover:text-ink"
  }`;
}

function SearchForm({
  className = "",
  inputClassName = "",
  onSubmitted,
}: {
  className?: string;
  inputClassName?: string;
  onSubmitted?: () => void;
}) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const currentQuery = params.get("q") ?? "";

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const query = String(data.get("q") ?? "").trim();
    navigate(query ? `/?q=${encodeURIComponent(query)}` : "/");
    onSubmitted?.();
  }

  return (
    <form role="search" onSubmit={handleSubmit} className={`relative ${className}`}>
      <Search
        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
        aria-hidden="true"
      />
      <input
        key={currentQuery}
        type="search"
        name="q"
        defaultValue={currentQuery}
        aria-label="Search stories"
        placeholder="Search stories, writers, topics…"
        className={`h-10 w-full rounded-full border border-line bg-paper-light/70 pl-10 pr-4 text-[13px] text-ink placeholder:text-ink-muted/80 transition-all duration-200 focus:border-ink/30 focus:bg-paper-light focus:outline-none focus:ring-4 focus:ring-ink/5 ${inputClassName}`}
      />
    </form>
  );
}

interface NavbarProps {
  /** Opens the Cmd/Ctrl+K command palette owned by the app shell. */
  onOpenSearch?: () => void;
}

export function Navbar({ onOpenSearch }: NavbarProps) {
  const { user, isLoading, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  const isHome = location.pathname === "/";
  const q = params.get("q");
  const tag = params.get("tag");
  const tab = params.get("tab");
  const isRead = isHome && !q && !tag && tab !== "trending" && tab !== "following";
  const isTrending = isHome && tab === "trending" && !q && !tag;
  const isFollowing = isHome && tab === "following" && !q && !tag;
  const nextParam = encodeURIComponent(`${location.pathname}${location.search}`);
  const signInHref = isHome ? "/signin" : `/signin?next=${nextParam}`;
  const signUpHref = isHome ? "/signup" : `/signup?next=${nextParam}`;

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setUserOpen(false);
        setMobileOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setUserOpen(false);
        setMobileOpen(false);
      }
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut();
      setUserOpen(false);
      setMobileOpen(false);
      navigate("/");
      toast.success("Signed out. See you soon.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 border-b border-line/80 bg-paper/85 backdrop-blur-xl"
    >
      <div className="container-ink flex h-[68px] items-center justify-between gap-3">
        <div className="flex items-center gap-6 xl:gap-8">
          <Logo onClick={() => setMobileOpen(false)} />
          <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
            <Link to="/" onClick={() => setMobileOpen(false)} className={navLinkClass(isRead)}>
              Read
            </Link>
            <Link
              to="/?tab=trending"
              onClick={() => setMobileOpen(false)}
              className={navLinkClass(isTrending)}
            >
              Trending
            </Link>
            {user ? (
              <Link
                to="/?tab=following"
                onClick={() => setMobileOpen(false)}
                className={navLinkClass(isFollowing)}
              >
                Following
              </Link>
            ) : null}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenSearch}
            aria-label="Search stories, writers, and topics"
            aria-keyshortcuts="Control+K Meta+K"
            className="hidden h-10 w-48 items-center gap-2 rounded-full border border-line bg-paper-light/70 pl-3.5 pr-2 text-left text-[13px] text-ink-muted transition-all duration-200 hover:border-line-strong hover:bg-paper-light focus:outline-none focus:ring-4 focus:ring-ink/5 lg:flex xl:w-64"
          >
            <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">Search stories, writers…</span>
            <kbd className="kbd hidden shrink-0 xl:inline-flex">{IS_MAC ? "⌘K" : "Ctrl K"}</kbd>
          </button>

          {isLoading ? (
            <div className="skeleton ml-1 h-9 w-24 rounded-full" />
          ) : user ? (
            <div className="ml-1 flex items-center gap-2">
              <NotificationBell onOpen={() => setUserOpen(false)} />
              <Link
                to="/write"
                onClick={() => setUserOpen(false)}
                className={buttonClass("secondary", "sm", "hidden sm:inline-flex")}
              >
                <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
                Write
              </Link>
              <div className="relative">
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={userOpen}
                  aria-label="Account menu"
                  onClick={() => setUserOpen((open) => !open)}
                  className="flex items-center gap-1.5 rounded-full border border-line bg-paper-light p-1 transition-colors hover:border-line-strong"
                >
                  <Avatar name={user.name} src={user.avatarUrl} size="sm" />
                  <ChevronDown
                    className={`mr-1.5 h-3.5 w-3.5 text-ink-muted transition-transform duration-200 ${
                      userOpen ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {userOpen ? (
                  <div
                    role="menu"
                    className="dropdown-in absolute right-0 top-[calc(100%+10px)] z-50 w-64 overflow-hidden rounded-2xl border border-line bg-paper-light shadow-float"
                  >
                    <div className="border-b border-line px-4 py-3.5">
                      <p className="truncate text-sm font-semibold text-ink">{user.name}</p>
                      <p className="mt-0.5 truncate text-xs text-ink-muted">@{user.username}</p>
                    </div>
                    <div className="p-1.5">
                      <Link
                        role="menuitem"
                        to={`/profile/${user.username}`}
                        onClick={() => setUserOpen(false)}
                        className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-ink-soft transition-colors hover:bg-paper hover:text-ink"
                      >
                        <UserRound className="h-4 w-4" aria-hidden="true" />
                        Profile
                      </Link>
                      <Link
                        role="menuitem"
                        to="/dashboard"
                        onClick={() => setUserOpen(false)}
                        className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-ink-soft transition-colors hover:bg-paper hover:text-ink"
                      >
                        <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
                        Your stories
                      </Link>
                      <Link
                        role="menuitem"
                        to="/bookmarks"
                        onClick={() => setUserOpen(false)}
                        className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-ink-soft transition-colors hover:bg-paper hover:text-ink"
                      >
                        <Bookmark className="h-4 w-4" aria-hidden="true" />
                        Reading list
                      </Link>
                      <Link
                        role="menuitem"
                        to="/settings"
                        onClick={() => setUserOpen(false)}
                        className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-ink-soft transition-colors hover:bg-paper hover:text-ink"
                      >
                        <Settings className="h-4 w-4" aria-hidden="true" />
                        Settings
                      </Link>
                    </div>
                    <div className="border-t border-line p-1.5">
                      <button
                        type="button"
                        role="menuitem"
                        disabled={signingOut}
                        onClick={() => void handleSignOut()}
                        className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-ink-soft transition-colors hover:bg-paper hover:text-accent-dark disabled:opacity-50"
                      >
                        <LogOut className="h-4 w-4" aria-hidden="true" />
                        {signingOut ? "Signing out…" : "Sign out"}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="ml-1 flex items-center gap-1.5">
              <Link
                to={signInHref}
                className="hidden rounded-full px-3.5 py-2 text-[13.5px] font-medium text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink sm:inline-flex"
              >
                Sign in
              </Link>
              <Link to={signUpHref} className={buttonClass("primary", "sm", "hidden sm:inline-flex")}>
                Get started
              </Link>
            </div>
          )}

          <button
            type="button"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((open) => !open)}
            className="ml-1 inline-flex h-10 w-10 items-center justify-center rounded-full text-ink transition-colors hover:bg-paper-deep md:hidden"
          >
            {mobileOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {mobileOpen ? (
        <div className="dropdown-in absolute inset-x-0 top-full border-b border-line bg-paper-light px-5 pb-6 pt-4 shadow-float md:hidden">
          <SearchForm className="mb-4" onSubmitted={() => setMobileOpen(false)} />
          <nav aria-label="Mobile" className="flex flex-col">
            <Link
              to="/"
              onClick={() => setMobileOpen(false)}
              className="rounded-xl px-2 py-3 text-[15px] font-medium text-ink hover:bg-paper"
            >
              Read
            </Link>
            <Link
              to="/?tab=trending"
              onClick={() => setMobileOpen(false)}
              className="rounded-xl px-2 py-3 text-[15px] font-medium text-ink hover:bg-paper"
            >
              Trending
            </Link>
            {user ? (
              <>
                <Link
                  to="/?tab=following"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-xl px-2 py-3 text-[15px] font-medium text-ink hover:bg-paper"
                >
                  Following
                </Link>
                <Link
                  to="/write"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-xl px-2 py-3 text-[15px] font-medium text-ink hover:bg-paper"
                >
                  Write a story
                </Link>
                <Link
                  to="/dashboard"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-xl px-2 py-3 text-[15px] font-medium text-ink hover:bg-paper"
                >
                  Your stories
                </Link>
                <Link
                  to="/bookmarks"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-xl px-2 py-3 text-[15px] font-medium text-ink hover:bg-paper"
                >
                  Reading list
                </Link>
                <Link
                  to="/notifications"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-xl px-2 py-3 text-[15px] font-medium text-ink hover:bg-paper"
                >
                  Notifications
                </Link>
                <Link
                  to="/settings"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-xl px-2 py-3 text-[15px] font-medium text-ink hover:bg-paper"
                >
                  Settings
                </Link>
                <button
                  type="button"
                  disabled={signingOut}
                  onClick={() => void handleSignOut()}
                  className="mt-1 rounded-xl px-2 py-3 text-left text-[15px] font-medium text-accent-dark hover:bg-paper disabled:opacity-50"
                >
                  {signingOut ? "Signing out…" : "Sign out"}
                </button>
              </>
            ) : (
              <div className="mt-4 flex gap-2">
                <Link
                  to={signInHref}
                  onClick={() => setMobileOpen(false)}
                  className={buttonClass("secondary", "md", "flex-1")}
                >
                  Sign in
                </Link>
                <Link
                  to={signUpHref}
                  onClick={() => setMobileOpen(false)}
                  className={buttonClass("primary", "md", "flex-1")}
                >
                  Get started
                </Link>
              </div>
            )}
          </nav>
        </div>
      ) : null}
    </header>
  );
}
