import type {
  AuthorSummary,
  NotificationItem,
  PostDetail,
  SessionInfo,
  SessionUser,
} from "@inkwell/common";

export const testUser: SessionUser = {
  id: "user-1",
  name: "Maya Chen",
  username: "maya_chen",
  bio: "Writing about software, design, and the craft of building things.",
  avatarUrl: null,
  email: "maya@inkwell.dev",
  createdAt: "2026-01-15T10:00:00.000Z",
};

export const otherAuthor: AuthorSummary = {
  id: "user-2",
  name: "Jonas Weber",
  username: "jonas_weber",
  bio: "Systems engineer.",
  avatarUrl: null,
};

export function makePostDetail(overrides: Partial<PostDetail> = {}): PostDetail {
  return {
    id: "post-1",
    slug: "quiet-typography",
    title: "Quiet Typography",
    excerpt: "Notes on type that gets out of the way.",
    coverImage: null,
    published: false,
    publishedAt: null,
    createdAt: "2026-02-01T09:00:00.000Z",
    updatedAt: "2026-02-02T09:00:00.000Z",
    readingTime: 2,
    author: {
      id: testUser.id,
      name: testUser.name,
      username: testUser.username,
      bio: testUser.bio,
      avatarUrl: testUser.avatarUrl,
    },
    tags: [{ name: "Design", slug: "design" }],
    stats: { likes: 0, comments: 0, views: 0 },
    viewer: { liked: false, bookmarked: false },
    content: "Good typography is invisible until it is missing.",
    ...overrides,
  };
}

export function makeNotification(overrides: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id: "notif-1",
    type: "LIKE",
    read: false,
    createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    actor: otherAuthor,
    post: { slug: "quiet-typography", title: "Quiet Typography" },
    comment: null,
    ...overrides,
  };
}

export function makeSession(overrides: Partial<SessionInfo> = {}): SessionInfo {
  return {
    id: "session-1",
    current: true,
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    ip: "127.0.0.1",
    createdAt: "2026-01-15T10:00:00.000Z",
    lastSeenAt: new Date(Date.now() - 60_000).toISOString(),
    expiresAt: "2026-02-15T10:00:00.000Z",
    ...overrides,
  };
}
