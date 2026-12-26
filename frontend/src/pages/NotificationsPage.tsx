import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, BellRing, CheckCheck, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import type { NotificationItem } from "@inkwell/common";
import { errorMessage } from "../lib/api";
import { notificationTarget } from "../lib/notifications";
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotificationsFeed,
} from "../lib/queries";
import { usePageTitle } from "../hooks/usePageTitle";
import { EmptyState, ErrorState } from "../components/FeedStates";
import { NotificationRow } from "../components/NotificationRow";
import { buttonClass } from "../components/ui/buttonStyles";

type Filter = "all" | "unread";

function NotificationSkeleton() {
  return (
    <div className="flex gap-4 px-4 py-5 sm:px-6">
      <div className="skeleton h-10 w-10 shrink-0 rounded-full" />
      <div className="flex-1 space-y-2.5">
        <div className="skeleton h-4 w-11/12 rounded-full" />
        <div className="skeleton h-4 w-2/3 rounded-full" />
        <div className="skeleton h-3 w-24 rounded-full" />
      </div>
    </div>
  );
}

export function NotificationsPage() {
  usePageTitle("Notifications");
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Filter>("all");

  const feed = useNotificationsFeed(filter === "unread");
  const markAll = useMarkAllNotificationsRead();
  const markOne = useMarkNotificationRead();

  const items = feed.data?.pages.flatMap((page) => page.data) ?? [];
  const unreadCount = feed.data?.pages[0]?.unreadCount ?? 0;
  const total = feed.data?.pages[0]?.meta.total ?? 0;

  function handleSelect(item: NotificationItem) {
    if (!item.read) {
      markOne.mutate(item.id, {
        onError: (error) => toast.error(errorMessage(error)),
      });
    }
    navigate(notificationTarget(item));
  }

  function handleMarkAll() {
    markAll.mutate(undefined, {
      onSuccess: (result) => {
        toast.success(
          result.updated > 0
            ? `Marked ${result.updated} ${result.updated === 1 ? "notification" : "notifications"} as read.`
            : "You're already all caught up.",
        );
      },
      onError: (error) => toast.error(errorMessage(error)),
    });
  }

  const tabs: Array<{ id: Filter; label: string }> = [
    { id: "all", label: "All" },
    { id: "unread", label: unreadCount > 0 ? `Unread (${unreadCount})` : "Unread" },
  ];

  return (
    <>
      <section className="border-b border-line bg-paper-light/50">
        <div className="container-ink py-10 lg:py-12">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <span className="eyebrow text-accent-dark">Activity</span>
              <h1 className="mt-2 font-serif text-[40px] font-medium leading-[1.02] tracking-[-0.035em] text-ink sm:text-[48px]">
                Notifications.
              </h1>
              <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-ink-soft">
                Likes, replies, new followers, and fresh stories from the writers you follow —
                gathered in one quiet place.
              </p>
            </div>
            <button
              type="button"
              onClick={handleMarkAll}
              disabled={unreadCount === 0 || markAll.isPending || feed.isPending}
              className={buttonClass("secondary", "sm", "w-fit")}
            >
              {markAll.isPending ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Mark all as read
            </button>
          </div>
        </div>
      </section>

      <section className="container-ink py-10 lg:py-12">
        <div className="mx-auto max-w-3xl">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-5">
            <div
              role="tablist"
              aria-label="Filter notifications"
              className="inline-flex rounded-full border border-line bg-paper-light p-1"
            >
              {tabs.map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(tab.id)}
                    className={`rounded-full px-4 py-2 text-[13px] font-semibold transition-colors ${
                      active
                        ? "bg-ink text-paper"
                        : "text-ink-soft hover:bg-paper-deep hover:text-ink"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
            {!feed.isPending && !feed.isError ? (
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-ink-muted">
                {total} {total === 1 ? "notification" : "notifications"}
              </p>
            ) : null}
          </div>

          {feed.isPending ? (
            <div className="mt-6 overflow-hidden rounded-3xl border border-line bg-paper-light shadow-card">
              <NotificationSkeleton />
              <NotificationSkeleton />
              <NotificationSkeleton />
              <NotificationSkeleton />
            </div>
          ) : feed.isError ? (
            <ErrorState
              className="mt-8"
              title="Notifications couldn't load"
              message={errorMessage(feed.error)}
              onRetry={() => void feed.refetch()}
            />
          ) : items.length === 0 ? (
            <EmptyState
              className="mt-8"
              icon={filter === "unread" ? CheckCheck : Bell}
              title={filter === "unread" ? "You're all caught up" : "Nothing here yet"}
              description={
                filter === "unread"
                  ? "Every notification has been read. Switch back to All to revisit earlier activity."
                  : "When readers appreciate your stories, reply to you, or writers you follow publish something new, you'll see it here."
              }
              action={
                filter === "unread" ? (
                  <button
                    type="button"
                    onClick={() => setFilter("all")}
                    className={buttonClass("secondary", "md")}
                  >
                    <BellRing className="h-4 w-4" aria-hidden="true" />
                    Show all notifications
                  </button>
                ) : undefined
              }
            />
          ) : (
            <>
              <ul className="mt-6 overflow-hidden rounded-3xl border border-line bg-paper-light shadow-card">
                {items.map((item) => (
                  <NotificationRow key={item.id} item={item} onSelect={handleSelect} />
                ))}
              </ul>
              {feed.hasNextPage ? (
                <div className="flex justify-center pt-8">
                  <button
                    type="button"
                    onClick={() => void feed.fetchNextPage()}
                    disabled={feed.isFetchingNextPage}
                    className={buttonClass("secondary", "md", "min-w-44")}
                  >
                    {feed.isFetchingNextPage ? "Loading more…" : "Load older notifications"}
                  </button>
                </div>
              ) : (
                <p className="pt-8 text-center text-xs font-medium uppercase tracking-[0.16em] text-ink-muted">
                  You&apos;re all caught up
                </p>
              )}
            </>
          )}
        </div>
      </section>
    </>
  );
}
