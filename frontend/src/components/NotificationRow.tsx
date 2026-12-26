import type { NotificationItem, NotificationType } from "@inkwell/common";
import {
  ArrowUpRight,
  FileText,
  Heart,
  MessageCircle,
  Reply,
  UserPlus,
} from "lucide-react";
import { timeAgo } from "../lib/format";
import { notificationVerb } from "../lib/notifications";
import { Avatar } from "./ui/Avatar";

function TypeIcon({ type }: { type: NotificationType }) {
  const className = "h-2.5 w-2.5";
  switch (type) {
    case "LIKE":
      return <Heart className={`${className} fill-accent text-accent`} aria-hidden="true" />;
    case "COMMENT":
      return <MessageCircle className={className} aria-hidden="true" />;
    case "REPLY":
      return <Reply className={className} aria-hidden="true" />;
    case "FOLLOW":
      return <UserPlus className={className} aria-hidden="true" />;
    case "NEW_POST":
      return <FileText className={className} aria-hidden="true" />;
  }
}

interface NotificationRowProps {
  item: NotificationItem;
  onSelect: (item: NotificationItem) => void;
  /** Drops the row chrome for the navbar dropdown preview. */
  compact?: boolean;
}

/** One activity row, shared by the navbar bell and the notifications page. */
export function NotificationRow({ item, onSelect, compact = false }: NotificationRowProps) {
  const showStoryTitle = Boolean(item.post) && item.type !== "FOLLOW";

  return (
    <li className={compact ? "" : "border-b border-line last:border-b-0"}>
      <button
        type="button"
        onClick={() => onSelect(item)}
        className={`group flex w-full items-start gap-3 text-left transition-colors hover:bg-paper ${
          compact ? "px-4 py-3" : "px-4 py-4 sm:px-6"
        } ${item.read ? "bg-transparent" : "bg-accent-soft/35"}`}
      >
        <span className="relative shrink-0">
          <Avatar name={item.actor.name} src={item.actor.avatarUrl} size={compact ? "sm" : "md"} />
          <span className="absolute -bottom-1 -right-1 flex h-[18px] w-[18px] items-center justify-center rounded-full border border-line bg-paper-light text-ink-soft">
            <TypeIcon type={item.type} />
          </span>
        </span>

        <span className="min-w-0 flex-1">
          <span className="block text-sm leading-snug text-ink-soft">
            <span className="font-semibold text-ink">{item.actor.name}</span>{" "}
            {notificationVerb(item.type)}
            {showStoryTitle && item.post ? (
              <span className="font-medium text-ink"> “{item.post.title}”</span>
            ) : null}
          </span>

          {item.comment ? (
            <span className="mt-1.5 line-clamp-2 block rounded-xl bg-paper px-3 py-2 text-xs leading-relaxed text-ink-soft">
              {item.comment.excerpt}
            </span>
          ) : null}

          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-muted">
            <time dateTime={item.createdAt}>{timeAgo(item.createdAt)}</time>
            {!item.read ? (
              <span className="inline-flex items-center gap-1 font-semibold text-accent-dark">
                <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
                <span className="sr-only">Unread: </span>
                New
              </span>
            ) : null}
          </span>
        </span>

        {!compact ? (
          <ArrowUpRight
            className="mt-1 h-4 w-4 shrink-0 text-ink-muted opacity-0 transition-opacity group-hover:opacity-100"
            aria-hidden="true"
          />
        ) : null}
      </button>
    </li>
  );
}
