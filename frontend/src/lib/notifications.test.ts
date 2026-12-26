import { describe, expect, it } from "vitest";
import { makeNotification } from "../test/fixtures";
import { notificationTarget, notificationVerb, unreadBadgeLabel } from "./notifications";

describe("notificationTarget", () => {
  it("routes follows to the actor's profile", () => {
    const item = makeNotification({ type: "FOLLOW", post: null });
    expect(notificationTarget(item)).toBe("/profile/jonas_weber");
  });

  it("routes likes and new-post notifications to the story", () => {
    expect(notificationTarget(makeNotification({ type: "LIKE" }))).toBe("/blog/quiet-typography");
    expect(notificationTarget(makeNotification({ type: "NEW_POST" }))).toBe(
      "/blog/quiet-typography",
    );
  });

  it("routes comments and replies to the story's discussion", () => {
    expect(notificationTarget(makeNotification({ type: "COMMENT" }))).toBe(
      "/blog/quiet-typography#comments",
    );
    expect(notificationTarget(makeNotification({ type: "REPLY" }))).toBe(
      "/blog/quiet-typography#comments",
    );
  });

  it("falls back sensibly when the story or comment was deleted", () => {
    expect(notificationTarget(makeNotification({ type: "COMMENT", post: null }))).toBe(
      "/notifications",
    );
    expect(notificationTarget(makeNotification({ type: "REPLY", post: null }))).toBe(
      "/notifications",
    );
    expect(notificationTarget(makeNotification({ type: "NEW_POST", post: null }))).toBe(
      "/profile/jonas_weber",
    );
  });
});

describe("notificationVerb", () => {
  it("describes every notification type", () => {
    expect(notificationVerb("LIKE")).toBe("liked your story");
    expect(notificationVerb("COMMENT")).toBe("commented on your story");
    expect(notificationVerb("REPLY")).toBe("replied to your comment on");
    expect(notificationVerb("FOLLOW")).toBe("started following you");
    expect(notificationVerb("NEW_POST")).toBe("published a new story");
  });
});

describe("unreadBadgeLabel", () => {
  it("summarises the unread count for assistive tech", () => {
    expect(unreadBadgeLabel(0)).toBe("Notifications");
    expect(unreadBadgeLabel(-3)).toBe("Notifications");
    expect(unreadBadgeLabel(1)).toBe("Notifications (1 unread)");
    expect(unreadBadgeLabel(99)).toBe("Notifications (99 unread)");
    expect(unreadBadgeLabel(150)).toBe("Notifications (99+ unread)");
  });
});
