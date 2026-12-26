import type { NotificationItem } from "@inkwell/common";

/**
 * Where clicking a notification should take the reader. Notifications whose
 * story or comment has since been deleted fall back to the activity page.
 */
export function notificationTarget(item: NotificationItem): string {
  if (item.type === "FOLLOW") return `/profile/${item.actor.username}`;
  if (item.post) {
    return item.type === "COMMENT" || item.type === "REPLY"
      ? `/blog/${item.post.slug}#comments`
      : `/blog/${item.post.slug}`;
  }
  if (item.type === "COMMENT" || item.type === "REPLY") return "/notifications";
  return `/profile/${item.actor.username}`;
}

/** Short verb phrase shown after the actor's name. */
export function notificationVerb(type: NotificationItem["type"]): string {
  switch (type) {
    case "LIKE":
      return "liked your story";
    case "COMMENT":
      return "commented on your story";
    case "REPLY":
      return "replied to your comment on";
    case "FOLLOW":
      return "started following you";
    case "NEW_POST":
      return "published a new story";
  }
}

export function unreadBadgeLabel(count: number): string {
  if (count <= 0) return "Notifications";
  if (count > 99) return "Notifications (99+ unread)";
  return `Notifications (${count} unread)`;
}
