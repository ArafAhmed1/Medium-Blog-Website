import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bell, CheckCheck, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import type { NotificationItem } from "@inkwell/common";
import { useAuth } from "../context/auth-context";
import { errorMessage } from "../lib/api";
import { notificationTarget, unreadBadgeLabel } from "../lib/notifications";
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotificationPreview,
  useUnreadCount,
} from "../lib/queries";
import { NotificationRow } from "./NotificationRow";

interface NotificationBellProps {
  /** Called when the dropdown opens so the navbar can close its other menus. */
  onOpen?: () => void;
}

/**
 * Navbar bell with an unread badge and a recent-activity dropdown. The unread
 * count is polled every 30 seconds; opening the panel loads the latest six
 * notifications.
 */
export function NotificationBell({ onOpen }: NotificationBellProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const unreadQuery = useUnreadCount(Boolean(user));
  const previewQuery = useNotificationPreview(open && Boolean(user));
  const markAll = useMarkAllNotificationsRead();
  const markOne = useMarkNotificationRead();

  const unreadCount = unreadQuery.data ?? 0;

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!user) return null;

  const items = previewQuery.data?.data ?? [];

  function handleToggle() {
    if (!open) onOpen?.();
    setOpen((current) => !current);
  }

  function handleSelect(item: NotificationItem) {
    setOpen(false);
    if (!item.read) {
      markOne.mutate(item.id, {
        onError: (error) => toast.error(errorMessage(error)),
      });
    }
    navigate(notificationTarget(item));
  }

  function handleMarkAll() {
    markAll.mutate(undefined, {
      onSuccess: () => toast.success("All caught up."),
      onError: (error) => toast.error(errorMessage(error)),
    });
  }

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={unreadBadgeLabel(unreadCount)}
        onClick={handleToggle}
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-line bg-paper-light text-ink-soft transition-colors hover:border-line-strong hover:text-ink aria-expanded:border-ink/30 aria-expanded:bg-paper"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unreadCount > 0 ? (
          <span className="absolute -right-1 -top-1 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold leading-none text-white ring-2 ring-paper">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="menu"
          aria-label="Recent notifications"
          className="dropdown-in absolute right-0 top-[calc(100%+10px)] z-50 w-[min(92vw,380px)] overflow-hidden rounded-2xl border border-line bg-paper-light shadow-float"
        >
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-ink">Notifications</p>
              <p className="text-[11px] text-ink-muted">
                {unreadCount > 0 ? `${unreadCount} unread` : "You're all caught up"}
              </p>
            </div>
            <button
              type="button"
              onClick={handleMarkAll}
              disabled={unreadCount === 0 || markAll.isPending}
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-semibold text-ink-soft transition-colors hover:bg-paper hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
            >
              {markAll.isPending ? (
                <LoaderCircle className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Mark all read
            </button>
          </div>

          <div className="max-h-[min(60vh,380px)] overflow-y-auto">
            {previewQuery.isPending ? (
              <div className="space-y-4 px-4 py-5" aria-label="Loading notifications">
                {[0, 1, 2].map((index) => (
                  <div key={index} className="flex gap-3">
                    <div className="skeleton h-8 w-8 shrink-0 rounded-full" />
                    <div className="flex-1 space-y-2">
                      <div className="skeleton h-3.5 w-full rounded-full" />
                      <div className="skeleton h-3 w-2/3 rounded-full" />
                    </div>
                  </div>
                ))}
              </div>
            ) : previewQuery.isError ? (
              <div className="px-4 py-8 text-center">
                <p className="text-sm text-ink-soft">{errorMessage(previewQuery.error)}</p>
                <button
                  type="button"
                  onClick={() => void previewQuery.refetch()}
                  className="mt-3 text-xs font-semibold text-accent-dark hover:text-accent"
                >
                  Try again
                </button>
              </div>
            ) : items.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-paper text-ink-muted">
                  <Bell className="h-5 w-5" aria-hidden="true" />
                </span>
                <p className="mt-3 font-serif text-lg text-ink">Quiet in here for now.</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  Likes, replies, and new stories from writers you follow will show up here.
                </p>
              </div>
            ) : (
              <ul>
                {items.map((item) => (
                  <NotificationRow key={item.id} item={item} onSelect={handleSelect} compact />
                ))}
              </ul>
            )}
          </div>

          <Link
            to="/notifications"
            onClick={() => setOpen(false)}
            className="block border-t border-line bg-paper/60 px-4 py-2.5 text-center text-xs font-semibold text-accent-dark transition-colors hover:bg-paper hover:text-accent"
          >
            View all notifications
          </Link>
        </div>
      ) : null}
    </div>
  );
}
