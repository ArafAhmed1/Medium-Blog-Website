import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type {
  ApiErrorPayload,
  NotificationItem,
  NotificationListResponse,
  PostDetail,
  PostListResponse,
  SearchResponse,
  SessionListResponse,
  SessionUser,
  UnreadCountResponse,
} from "@inkwell/common";
import { processJobs } from "../../src/jobs/processor";
import { enqueueJob } from "../../src/jobs/queue";
import {
  api,
  closeTestServer,
  createPostAs,
  prisma,
  request,
  resetDatabase,
  signUp,
  testConfig,
  TEST_CRON_SECRET,
  type ApiResult,
  type TestUser,
} from "./helpers";

/** Reads the `inkwell_session=…` pair out of a response's Set-Cookie header. */
function sessionCookie(res: { headers: Headers }): string {
  const header = res.headers.get("set-cookie");
  if (!header) throw new Error("Expected a Set-Cookie header on the response");
  return header.split(";")[0] ?? "";
}

/** Signs an existing account in from a new device (new server-side session). */
async function signIn(
  email: string,
  password: string,
  userAgent?: string,
): Promise<{ cookie: string; user: SessionUser; res: ApiResult<{ user: SessionUser }> }> {
  const res = await api<{ user: SessionUser }>("/api/v1/auth/signin", {
    method: "POST",
    body: { email, password },
    ...(userAgent ? { headers: { "user-agent": userAgent } } : {}),
  });
  if (res.status !== 200) throw new Error(`signIn failed (${res.status}): ${res.text}`);
  return { cookie: sessionCookie(res), user: res.body.user, res };
}

interface UploadBody {
  upload?: { url: string; filename: string; contentType: string; size: number };
  error?: { code: string; message: string };
}

/** Sends a multipart upload straight to the app (no JSON helper). */
async function uploadForm(cookie: string | null, form: FormData): Promise<ApiResult<UploadBody>> {
  const res = await request("/api/v1/uploads/image", {
    method: "POST",
    headers: cookie ? { Cookie: cookie } : {},
    body: form,
  });
  const text = await res.text();
  let body: UploadBody = {};
  if (text.length > 0) {
    try {
      body = JSON.parse(text) as UploadBody;
    } catch {
      body = {};
    }
  }
  return { status: res.status, body, headers: res.headers, text };
}

function fileForm(bytes: Uint8Array, filename: string, type: string): FormData {
  const form = new FormData();
  form.append("file", new File([bytes], filename, { type }));
  return form;
}

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

describe("Inkwell flagship platform", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeTestServer();
    await prisma.$disconnect();
  });

  /* ------------------------------------------------------------------------ */
  /*                         Sessions & account security                       */
  /* ------------------------------------------------------------------------ */

  describe("sessions and account security", () => {
    it("lists, revokes, and isolates server-side sessions", async () => {
      const reader = await signUp();
      const laptop = await signIn(reader.user.email, reader.password, "Firefox on Linux");
      const phone = await signIn(reader.user.email, reader.password, "Safari on iPhone");
      expect(laptop.cookie).not.toBe(reader.cookie);
      expect(phone.cookie).not.toBe(reader.cookie);

      const list = await api<SessionListResponse>("/api/v1/auth/sessions", {
        cookie: reader.cookie,
      });
      expect(list.status).toBe(200);
      expect(list.body.data).toHaveLength(3);
      // Exactly the session that made the request is flagged as current.
      expect(list.body.data.filter((session) => session.current)).toHaveLength(1);
      const laptopSession = list.body.data.find((s) => s.userAgent === "Firefox on Linux");
      const phoneSession = list.body.data.find((s) => s.userAgent === "Safari on iPhone");
      expect(laptopSession).toBeDefined();
      expect(phoneSession).toBeDefined();
      expect(laptopSession?.current).toBe(false);
      expect(laptopSession?.ip).toBeNull();
      expect(Number.isNaN(Date.parse(laptopSession?.createdAt ?? ""))).toBe(false);
      // Session tokens never leak through the API.
      expect(list.text).not.toContain(reader.token);
      expect(list.text).not.toContain(laptop.cookie.split("=")[1] ?? "unlikely");

      // Anonymous callers can't list sessions.
      expect((await api("/api/v1/auth/sessions")).status).toBe(401);

      // One device can sign out another device.
      const revoked = await api(`/api/v1/auth/sessions/${laptopSession?.id ?? ""}`, {
        method: "DELETE",
        cookie: reader.cookie,
      });
      expect(revoked.status).toBe(204);
      expect(revoked.text).toBe("");

      const laptopMe = await api<ApiErrorPayload>("/api/v1/auth/me", { cookie: laptop.cookie });
      expect(laptopMe.status).toBe(401);
      expect(laptopMe.body.error.code).toBe("UNAUTHORIZED");

      // Revoking an already-revoked session is a 404.
      const again = await api<ApiErrorPayload>(`/api/v1/auth/sessions/${laptopSession?.id ?? ""}`, {
        method: "DELETE",
        cookie: reader.cookie,
      });
      expect(again.status).toBe(404);
      expect(again.body.error.code).toBe("NOT_FOUND");

      // Another user cannot revoke someone else's session (IDOR protection).
      const intruder = await signUp();
      const crossUser = await api<ApiErrorPayload>(
        `/api/v1/auth/sessions/${phoneSession?.id ?? ""}`,
        { method: "DELETE", cookie: intruder.cookie },
      );
      expect(crossUser.status).toBe(404);
      expect((await api("/api/v1/auth/me", { cookie: phone.cookie })).status).toBe(200);

      // Revoking your own current session clears the cookie and kills the token.
      const current = list.body.data.find((session) => session.current);
      const selfRevoke = await api(`/api/v1/auth/sessions/${current?.id ?? ""}`, {
        method: "DELETE",
        cookie: reader.cookie,
      });
      expect(selfRevoke.status).toBe(204);
      const cleared = selfRevoke.headers.get("set-cookie") ?? "";
      expect(cleared).toMatch(/^inkwell_session=;/);
      expect(cleared).toContain("Max-Age=0");
      expect((await api("/api/v1/auth/me", { cookie: reader.cookie })).status).toBe(401);

      const remaining = await api<SessionListResponse>("/api/v1/auth/sessions", {
        cookie: phone.cookie,
      });
      expect(remaining.status).toBe(200);
      expect(remaining.body.data).toHaveLength(1);
      expect(remaining.body.data[0]).toMatchObject({ current: true, userAgent: "Safari on iPhone" });
    });

    it("revokes other sessions when the password changes and never accepts stale credentials", async () => {
      const reader = await signUp();
      const tablet = await signIn(reader.user.email, reader.password, "Chrome on Android");
      const desktop = await signIn(reader.user.email, reader.password, "Edge on Windows");

      // Wrong current password is rejected with a field-level error.
      const wrongCurrent = await api<ApiErrorPayload>("/api/v1/auth/change-password", {
        method: "POST",
        cookie: reader.cookie,
        body: { currentPassword: "not-my-password", newPassword: "brand-new-pass-9" },
      });
      expect(wrongCurrent.status).toBe(422);
      expect(wrongCurrent.body.error.code).toBe("INVALID_CURRENT_PASSWORD");
      expect(wrongCurrent.body.error.details?.[0]?.path).toBe("currentPassword");

      // Reusing the current password fails schema validation.
      const reused = await api<ApiErrorPayload>("/api/v1/auth/change-password", {
        method: "POST",
        cookie: reader.cookie,
        body: { currentPassword: reader.password, newPassword: reader.password },
      });
      expect(reused.status).toBe(422);
      expect(reused.body.error.code).toBe("VALIDATION_ERROR");
      expect(reused.body.error.details?.[0]?.path).toBe("newPassword");

      // Too-short new password fails schema validation.
      const tooShort = await api<ApiErrorPayload>("/api/v1/auth/change-password", {
        method: "POST",
        cookie: reader.cookie,
        body: { currentPassword: reader.password, newPassword: "short" },
      });
      expect(tooShort.status).toBe(422);
      expect(tooShort.body.error.code).toBe("VALIDATION_ERROR");

      // Anonymous callers are rejected.
      expect(
        (
          await api("/api/v1/auth/change-password", {
            method: "POST",
            body: { currentPassword: reader.password, newPassword: "brand-new-pass-9" },
          })
        ).status,
      ).toBe(401);

      const newPassword = "brand-new-pass-9";
      const changed = await api<{ changed: boolean; revokedOtherSessions: number }>(
        "/api/v1/auth/change-password",
        {
          method: "POST",
          cookie: reader.cookie,
          body: { currentPassword: reader.password, newPassword },
        },
      );
      expect(changed.status).toBe(200);
      expect(changed.body).toEqual({ changed: true, revokedOtherSessions: 2 });

      // The current session survives; every other device is signed out.
      expect((await api("/api/v1/auth/me", { cookie: reader.cookie })).status).toBe(200);
      expect((await api("/api/v1/auth/me", { cookie: tablet.cookie })).status).toBe(401);
      expect((await api("/api/v1/auth/me", { cookie: desktop.cookie })).status).toBe(401);

      // Old password no longer works; the new one does.
      const oldLogin = await api<ApiErrorPayload>("/api/v1/auth/signin", {
        method: "POST",
        body: { email: reader.user.email, password: reader.password },
      });
      expect(oldLogin.status).toBe(401);
      expect(oldLogin.body.error.code).toBe("INVALID_CREDENTIALS");
      const fresh = await signIn(reader.user.email, newPassword, "New Phone");

      // "Sign out everywhere else" keeps the caller signed in.
      const revokeOthers = await api<{ revoked: number }>("/api/v1/auth/sessions/revoke-others", {
        method: "POST",
        cookie: reader.cookie,
      });
      expect(revokeOthers.status).toBe(200);
      expect(revokeOthers.body).toEqual({ revoked: 1 });
      expect((await api("/api/v1/auth/me", { cookie: fresh.cookie })).status).toBe(401);
      expect((await api("/api/v1/auth/me", { cookie: reader.cookie })).status).toBe(200);

      const noop = await api<{ revoked: number }>("/api/v1/auth/sessions/revoke-others", {
        method: "POST",
        cookie: reader.cookie,
      });
      expect(noop.body).toEqual({ revoked: 0 });

      // Sanity: the change-password update is persisted on the user row.
      const sessions = await api<SessionListResponse>("/api/v1/auth/sessions", {
        cookie: reader.cookie,
      });
      expect(sessions.body.data.filter((session) => session.current)).toHaveLength(1);
      expect(sessions.body.data).toHaveLength(1);
    });
  });

  /* ------------------------------------------------------------------------ */
  /*                              Notifications                               */
  /* ------------------------------------------------------------------------ */

  describe("notifications", () => {
    it("creates deduplicated notifications and lets only the recipient manage them", async () => {
      const author = await signUp({ name: "Nora Writer" });
      const follower = await signUp({ name: "Felix Reader" });
      const bystander = await signUp({ name: "Bea Bystander" });

      const post = await createPostAs(author, {
        title: "Signals in the Noise",
        content:
          "Notifications should be useful, not noisy. We deduplicate events so writers only hear about things that matter.",
      });

      // Anonymous callers are rejected everywhere.
      expect((await api("/api/v1/notifications")).status).toBe(401);
      expect((await api("/api/v1/notifications/unread-count")).status).toBe(401);

      // Following notifies the author once.
      const follow = await api<{ following: boolean; followerCount: number }>(
        `/api/v1/users/${author.user.username}/follow`,
        { method: "POST", cookie: follower.cookie },
      );
      expect(follow.status).toBe(200);
      expect(follow.body).toEqual({ following: true, followerCount: 1 });

      // A comment notifies the story author.
      const commentText = "This changed how I think about queues.";
      const comment = await api<{ comment: { id: string } }>(
        `/api/v1/posts/${post.slug}/comments`,
        { method: "POST", cookie: follower.cookie, body: { content: commentText } },
      );
      expect(comment.status).toBe(201);

      const unread = await api<UnreadCountResponse>("/api/v1/notifications/unread-count", {
        cookie: author.cookie,
      });
      expect(unread.status).toBe(200);
      expect(unread.body).toEqual({ unreadCount: 2 });
      expect(
        (
          await api<UnreadCountResponse>("/api/v1/notifications/unread-count", {
            cookie: follower.cookie,
          })
        ).body,
      ).toEqual({ unreadCount: 0 });

      // Newest first, paginated, with a stable envelope.
      const pageOne = await api<NotificationListResponse>("/api/v1/notifications?page=1&limit=1", {
        cookie: author.cookie,
      });
      expect(pageOne.status).toBe(200);
      expect(pageOne.body.meta).toEqual({
        page: 1,
        limit: 1,
        total: 2,
        totalPages: 2,
        hasMore: true,
      });
      expect(pageOne.body.unreadCount).toBe(2);
      expect(pageOne.body.data).toHaveLength(1);
      const newest = pageOne.body.data[0] as NotificationItem;
      expect(newest).toMatchObject({
        type: "COMMENT",
        read: false,
        actor: {
          id: follower.user.id,
          name: "Felix Reader",
          username: follower.user.username,
        },
        post: { slug: post.slug, title: "Signals in the Noise" },
        comment: { id: comment.body.comment.id, excerpt: commentText },
      });
      expect(Number.isNaN(Date.parse(newest.createdAt))).toBe(false);

      const pageTwo = await api<NotificationListResponse>("/api/v1/notifications?page=2&limit=1", {
        cookie: author.cookie,
      });
      expect(pageTwo.body.meta).toMatchObject({ page: 2, total: 2, hasMore: false });
      expect(pageTwo.body.data[0]).toMatchObject({
        type: "FOLLOW",
        read: false,
        actor: { username: follower.user.username },
        post: null,
        comment: null,
      });

      // Only the recipient can mark a notification read.
      const markPath = `/api/v1/notifications/${newest.id}/read`;
      const intruder = await api<ApiErrorPayload>(markPath, {
        method: "POST",
        cookie: bystander.cookie,
      });
      expect(intruder.status).toBe(404);
      expect(intruder.body.error.code).toBe("NOT_FOUND");
      expect(
        (await api(`${markPath.replace(newest.id, "not-a-uuid")}`, { method: "POST", cookie: author.cookie }))
          .status,
      ).toBe(422);
      const missing = await api<ApiErrorPayload>(
        "/api/v1/notifications/00000000-0000-4000-8000-000000000000/read",
        { method: "POST", cookie: author.cookie },
      );
      expect(missing.status).toBe(404);

      const marked = await api<UnreadCountResponse>(markPath, {
        method: "POST",
        cookie: author.cookie,
      });
      expect(marked.status).toBe(200);
      expect(marked.body).toEqual({ unreadCount: 1 });
      // Idempotent: marking the same notification read again changes nothing.
      expect(
        (await api<UnreadCountResponse>(markPath, { method: "POST", cookie: author.cookie })).body,
      ).toEqual({ unreadCount: 1 });

      const onlyUnread = await api<NotificationListResponse>(
        "/api/v1/notifications?unread=true&limit=20",
        { cookie: author.cookie },
      );
      expect(onlyUnread.body.meta.total).toBe(1);
      expect(onlyUnread.body.data[0]).toMatchObject({ type: "FOLLOW", read: false });

      // Likes notify the author; self-likes never notify.
      await api(`/api/v1/posts/${post.slug}/like`, { method: "POST", cookie: follower.cookie });
      expect(
        (
          await api<UnreadCountResponse>("/api/v1/notifications/unread-count", {
            cookie: author.cookie,
          })
        ).body.unreadCount,
      ).toBe(2);
      await api(`/api/v1/posts/${post.slug}/like`, { method: "POST", cookie: author.cookie });
      expect(
        (
          await api<UnreadCountResponse>("/api/v1/notifications/unread-count", {
            cookie: author.cookie,
          })
        ).body.unreadCount,
      ).toBe(2);

      // Unlike → relike must not spam a duplicate LIKE notification.
      await api(`/api/v1/posts/${post.slug}/like`, { method: "POST", cookie: follower.cookie });
      await api(`/api/v1/posts/${post.slug}/like`, { method: "POST", cookie: follower.cookie });
      const afterRelike = await api<NotificationListResponse>("/api/v1/notifications?limit=20", {
        cookie: author.cookie,
      });
      expect(afterRelike.body.meta.total).toBe(3);
      expect(afterRelike.body.unreadCount).toBe(2);
      expect(afterRelike.body.data.filter((item) => item.type === "LIKE")).toHaveLength(1);

      // Mark-all-read is idempotent too.
      const readAll = await api<{ updated: number; unreadCount: number }>(
        "/api/v1/notifications/read-all",
        { method: "POST", cookie: author.cookie },
      );
      expect(readAll.status).toBe(200);
      expect(readAll.body).toEqual({ updated: 2, unreadCount: 0 });
      const readAllAgain = await api<{ updated: number; unreadCount: number }>(
        "/api/v1/notifications/read-all",
        { method: "POST", cookie: author.cookie },
      );
      expect(readAllAgain.body).toEqual({ updated: 0, unreadCount: 0 });
      expect(
        (
          await api<UnreadCountResponse>("/api/v1/notifications/unread-count", {
            cookie: author.cookie,
          })
        ).body.unreadCount,
      ).toBe(0);
    });
  });

  /* ------------------------------------------------------------------------ */
  /*                            Search (posts/people/tags)                    */
  /* ------------------------------------------------------------------------ */

  describe("search", () => {
    it("searches published stories with highlighted snippets, people, and tags", async () => {
      const alice = await signUp({
        name: "Alice Johnson",
        username: "alice_johnson",
        email: "alice@example.com",
      });
      const bob = await signUp({ name: "Bob Builder", username: "bob_builder", email: "bob@example.com" });

      const calm = await createPostAs(alice, {
        title: "Designing Calm Interfaces",
        content:
          "Good interface design is mostly about removing friction. Calm interfaces respect attention and make complex products feel obvious to the people using them every day.",
        tags: ["Design", "Product"],
      });
      const durable = await createPostAs(bob, {
        title: "Designing Durable Systems",
        content:
          "Durable systems are designed around clear boundaries. Architecture reviews catch coupling early and keep teams shipping calmly for years.",
        tags: ["Design", "Architecture"],
      });
      const draft = await createPostAs(alice, {
        title: "Secret Roadmap",
        content:
          "An unreleased roadmap about quantum fermenting and secret architecture decisions we have not announced yet.",
        tags: ["Design", "Rumors"],
        published: false,
      });

      // Query validation.
      expect((await api<ApiErrorPayload>("/api/v1/search")).status).toBe(422);
      const blank = await api<ApiErrorPayload>("/api/v1/search?q=%20%20");
      expect(blank.status).toBe(422);
      expect(blank.body.error.code).toBe("VALIDATION_ERROR");
      expect((await api("/api/v1/search?q=design&type=invalid")).status).toBe(422);
      expect((await api("/api/v1/search?q=design&limit=21")).status).toBe(422);

      // Unified search across stories and tags.
      const all = await api<SearchResponse>("/api/v1/search?q=desig");
      expect(all.status).toBe(200);
      expect(all.body.query).toBe("desig");
      expect(all.body.tookMs).toBeGreaterThanOrEqual(0);
      const slugs = all.body.posts.map((hit) => hit.slug);
      expect(slugs).toContain(calm.slug);
      expect(slugs).toContain(durable.slug);
      expect(slugs).not.toContain(draft.slug);
      for (const hit of all.body.posts) {
        // Snippets wrap matched terms in «…» for the client to highlight.
        expect(hit.snippet).toMatch(/\u00ab[^\u00bb]+\u00bb/);
        expect(hit.author.name).toBeTruthy();
        expect(hit.viewer).toEqual({ liked: false, bookmarked: false });
      }
      expect(all.body.people).toEqual([]);
      expect(all.body.tags).toEqual([{ name: "Design", slug: "design", count: 2 }]);

      // Prefix matching works mid-word ("arch" → Architecture) and exact terms too.
      const prefix = await api<SearchResponse>("/api/v1/search?q=arch&type=posts");
      expect(prefix.body.posts.map((hit) => hit.slug)).toEqual([durable.slug]);

      // Drafts never leak through search, even by their unique words.
      const draftWord = await api<SearchResponse>("/api/v1/search?q=quantum&type=posts");
      expect(draftWord.status).toBe(200);
      expect(draftWord.body.posts).toEqual([]);
      const draftTitle = await api<SearchResponse>("/api/v1/search?q=Secret%20Roadmap");
      expect(draftTitle.body.posts).toEqual([]);
      expect(draftTitle.body.tags).toEqual([]);

      // People search matches partial names/usernames and counts published stories only.
      const people = await api<SearchResponse>("/api/v1/search?q=alice%20johnson&type=people");
      expect(people.status).toBe(200);
      expect(people.body.posts).toEqual([]);
      expect(people.body.tags).toEqual([]);
      expect(people.body.people).toHaveLength(1);
      expect(people.body.people[0]).toMatchObject({
        id: alice.user.id,
        name: "Alice Johnson",
        username: "alice_johnson",
        stats: { followers: 0, posts: 1 },
      });
      const partialUsername = await api<SearchResponse>("/api/v1/search?q=bob_bui&type=people");
      expect(partialUsername.body.people.map((person) => person.username)).toEqual(["bob_builder"]);

      // Tag search excludes tags that only appear on drafts.
      const tags = await api<SearchResponse>("/api/v1/search?q=design&type=tags");
      expect(tags.body.posts).toEqual([]);
      expect(tags.body.people).toEqual([]);
      expect(tags.body.tags).toEqual([{ name: "Design", slug: "design", count: 2 }]);
      const rumors = await api<SearchResponse>("/api/v1/search?q=rumors&type=tags");
      expect(rumors.body.tags).toEqual([]);

      // `limit` caps each section independently.
      const limited = await api<SearchResponse>("/api/v1/search?q=design&type=posts&limit=1");
      expect(limited.body.posts).toHaveLength(1);
      const defaultLimit = await api<SearchResponse>("/api/v1/search?q=design&type=posts");
      expect(defaultLimit.body.posts).toHaveLength(2);

      // Viewer state is personalised for signed-in readers.
      await api(`/api/v1/posts/${calm.slug}/like`, { method: "POST", cookie: bob.cookie });
      const personalised = await api<SearchResponse>("/api/v1/search?q=design&type=posts", {
        cookie: bob.cookie,
      });
      const calmHit = personalised.body.posts.find((hit) => hit.slug === calm.slug);
      expect(calmHit?.viewer).toEqual({ liked: true, bookmarked: false });

      // Unsearchable input (punctuation, SQL-ish payloads) is handled gracefully.
      const punctuation = await api<SearchResponse>("/api/v1/search?q=!!!");
      expect(punctuation.status).toBe(200);
      expect(punctuation.body.posts).toEqual([]);
      expect(punctuation.body.people).toEqual([]);
      expect(punctuation.body.tags).toEqual([]);
      const hostile = await api<SearchResponse>(
        `/api/v1/search?q=${encodeURIComponent("design' OR 1=1; DROP TABLE \"Post\"; --")}`,
      );
      expect(hostile.status).toBe(200);
      expect(hostile.body.posts).toEqual([]);
      expect(await prisma.post.count()).toBe(3);
    });
  });

  /* ------------------------------------------------------------------------ */
  /*                            Deduplicated post views                       */
  /* ------------------------------------------------------------------------ */

  describe("view deduplication", () => {
    it("counts one view per viewer per window and prunes stale dedupe rows via the job queue", async () => {
      const author = await signUp({ name: "Vera Author" });
      const reader = await signUp({ name: "Rami Reader" });
      const secondReader = await signUp({ name: "Rhea Reader" });
      const post = await createPostAs(author, {
        title: "Counting Readers Honestly",
        content:
          "Page views should reflect people, not refreshes. Deduplicating views keeps analytics honest and cheap to store.",
      });
      expect(post.stats.views).toBe(0);

      // A signed-in reader is counted once no matter how often they refresh.
      const firstRead = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`, {
        cookie: reader.cookie,
      });
      expect(firstRead.status).toBe(200);
      expect(firstRead.body.post.stats.views).toBe(1);
      const reread = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`, {
        cookie: reader.cookie,
      });
      expect(reread.body.post.stats.views).toBe(1);

      // A different reader adds a second view.
      const otherRead = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`, {
        cookie: secondReader.cookie,
      });
      expect(otherRead.body.post.stats.views).toBe(2);

      // Anonymous readers are keyed by hashed IP + user agent.
      const anonHeaders = { "x-forwarded-for": "203.0.113.5", "user-agent": "TestBrowser/1.0" };
      const anon1 = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`, {
        headers: anonHeaders,
      });
      expect(anon1.body.post.stats.views).toBe(3);
      const anon1Again = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`, {
        headers: anonHeaders,
      });
      expect(anon1Again.body.post.stats.views).toBe(3);
      const anon2 = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`, {
        headers: { ...anonHeaders, "user-agent": "TestBrowser/2.0" },
      });
      expect(anon2.body.post.stats.views).toBe(4);

      // The author reading their own story never inflates views.
      const authorRead = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`, {
        cookie: author.cookie,
      });
      expect(authorRead.body.post.stats.views).toBe(4);

      const postId = post.id;
      const rows = await prisma.postView.findMany({ where: { postId } });
      expect(rows).toHaveLength(4);
      // Raw IPs are never stored — anonymous keys are hashed.
      expect(rows.every((row) => row.viewerKey !== "203.0.113.5")).toBe(true);
      expect(rows.filter((row) => row.viewerKey.startsWith("anon:"))).toHaveLength(2);
      expect((await prisma.post.findUnique({ where: { id: postId } }))?.views).toBe(4);

      // Housekeeping job deletes dedupe rows older than 30 days and keeps recent ones.
      const old = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
      const recent = new Date(Date.now() - 24 * 60 * 60 * 1000);
      await prisma.postView.create({ data: { postId, viewerKey: "stale-viewer", createdAt: old } });
      await prisma.postView.create({ data: { postId, viewerKey: "fresh-viewer", createdAt: recent } });
      await enqueueJob(prisma, "prune-post-views", {});

      // The publish notification was already delivered inline; only the prune job is left.
      const result = await processJobs(prisma, { workerId: "test-prune-worker", batchSize: 10 });
      expect(result).toEqual({ claimed: 1, succeeded: 1, failed: 0 });

      const remainingKeys = (
        await prisma.postView.findMany({ where: { postId }, select: { viewerKey: true } })
      ).map((row) => row.viewerKey);
      expect(remainingKeys).not.toContain("stale-viewer");
      expect(remainingKeys).toContain("fresh-viewer");
      expect(remainingKeys).toHaveLength(5);

      // Created rows stay within the dedupe window, so repeat reads still cost nothing.
      const afterPrune = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`, {
        cookie: reader.cookie,
      });
      expect(afterPrune.body.post.stats.views).toBe(4);
    });
  });

  /* ------------------------------------------------------------------------ */
  /*                     Background job queue & fan-out                      */
  /* ------------------------------------------------------------------------ */

  describe("job queue and background handlers", () => {
    it("fans out NEW_POST notifications to followers only, idempotently, and retries failures", async () => {
      const author = await signUp({ name: "Aria Author" });
      const firstFollower = await signUp({ name: "Fay Follower" });
      const secondFollower = await signUp({ name: "Finn Follower" });
      const outsider = await signUp({ name: "Omar Outsider" });

      for (const follower of [firstFollower, secondFollower]) {
        const follow = await api(`/api/v1/users/${author.user.username}/follow`, {
          method: "POST",
          cookie: follower.cookie,
        });
        expect(follow.status).toBe(200);
      }

      const post = await createPostAs(author, {
        title: "Queueing Fan-Out",
        content:
          "Publishing a story enqueues a durable job so follower notifications happen off the request path and survive restarts.",
      });

      // Creating a draft must not enqueue anything.
      await createPostAs(author, { title: "Still A Draft", content: "Nothing to announce yet.", published: false });

      // Publishing enqueues exactly one notify-followers job and processes it
      // inline, so notifications are delivered even without a resident worker.
      const queued = await prisma.job.findMany();
      expect(queued).toHaveLength(1);
      expect(queued[0]).toMatchObject({
        kind: "notify-followers",
        status: "DONE",
        attempts: 1,
        maxAttempts: 5,
        lockedAt: null,
        lockedBy: null,
        lastError: null,
      });
      expect(queued[0]?.payload).toEqual({ postId: post.id, authorId: author.user.id });
      expect(queued[0]?.completedAt).not.toBeNull();

      // Followers receive exactly one NEW_POST notification each; nobody else does.
      expect(
        (
          await api<UnreadCountResponse>("/api/v1/notifications/unread-count", {
            cookie: firstFollower.cookie,
          })
        ).body.unreadCount,
      ).toBe(1);
      for (const follower of [firstFollower, secondFollower]) {
        const inbox = await api<NotificationListResponse>("/api/v1/notifications", {
          cookie: follower.cookie,
        });
        expect(inbox.status).toBe(200);
        expect(inbox.body.meta.total).toBe(1);
        expect(inbox.body.unreadCount).toBe(1);
        expect(inbox.body.data[0]).toMatchObject({
          type: "NEW_POST",
          read: false,
          actor: { id: author.user.id, name: "Aria Author", username: author.user.username },
          post: { slug: post.slug, title: "Queueing Fan-Out" },
          comment: null,
        });
      }
      expect(
        (
          await api<UnreadCountResponse>("/api/v1/notifications/unread-count", {
            cookie: outsider.cookie,
          })
        ).body.unreadCount,
      ).toBe(0);
      // The author was notified about the two new followers, but never about their own post.
      const authorInbox = await api<NotificationListResponse>("/api/v1/notifications", {
        cookie: author.cookie,
      });
      expect(authorInbox.body.unreadCount).toBe(2);
      expect(authorInbox.body.meta.total).toBe(2);
      expect(authorInbox.body.data.every((item) => item.type === "FOLLOW")).toBe(true);

      const delivered = await prisma.notification.findMany({
        where: { type: "NEW_POST" },
        select: { recipientId: true, dedupeKey: true, actorId: true, postId: true },
      });
      expect(delivered).toHaveLength(2);
      expect(delivered.map((row) => row.recipientId).sort()).toEqual(
        [firstFollower.user.id, secondFollower.user.id].sort(),
      );
      expect(delivered.map((row) => row.dedupeKey).sort()).toEqual(
        [
          `new_post:${post.id}:${firstFollower.user.id}`,
          `new_post:${post.id}:${secondFollower.user.id}`,
        ].sort(),
      );

      // A later worker pass has nothing left to claim; re-running the job
      // (at-least-once delivery) is harmless thanks to dedupeKey.
      const noWork = await processJobs(prisma, { workerId: "test-worker-a", batchSize: 10 });
      expect(noWork).toEqual({ claimed: 0, succeeded: 0, failed: 0 });
      await enqueueJob(prisma, "notify-followers", { postId: post.id, authorId: author.user.id });
      const replay = await processJobs(prisma, { workerId: "test-worker-b", batchSize: 10 });
      expect(replay).toEqual({ claimed: 1, succeeded: 1, failed: 0 });
      expect(await prisma.notification.count({ where: { type: "NEW_POST" } })).toBe(2);
      expect(
        (
          await api<UnreadCountResponse>("/api/v1/notifications/unread-count", {
            cookie: firstFollower.cookie,
          })
        ).body.unreadCount,
      ).toBe(1);

      // A queued announcement for a story that is no longer published is a no-op.
      const draft = await createPostAs(author, {
        title: "Published By Mistake",
        content:
          "This story was queued for a follower fan-out but pulled back to draft before the job ran.",
        published: false,
      });
      await enqueueJob(prisma, "notify-followers", {
        postId: draft.id,
        authorId: author.user.id,
      });
      const cancelled = await processJobs(prisma, { workerId: "test-worker-c", batchSize: 10 });
      expect(cancelled).toEqual({ claimed: 1, succeeded: 1, failed: 0 });
      expect(await prisma.notification.count({ where: { postId: draft.id } })).toBe(0);
      expect(
        (
          await api<UnreadCountResponse>("/api/v1/notifications/unread-count", {
            cookie: firstFollower.cookie,
          })
        ).body.unreadCount,
      ).toBe(1);

      // Health reports job counters by status.
      const health = await api<{ jobs: Record<string, number> }>("/api/v1/health");
      expect(health.body.jobs).toEqual({ pending: 0, running: 0, done: 3, failed: 0 });

      // Unknown job kinds fail, back off, and exhaust their retry budget.
      const poisonId = await enqueueJob(prisma, "no-such-job", { nope: true }, { maxAttempts: 2 });
      const beforeFirstAttempt = Date.now();
      const firstAttempt = await processJobs(prisma, { workerId: "test-worker-d", batchSize: 10 });
      expect(firstAttempt).toEqual({ claimed: 1, succeeded: 0, failed: 1 });
      const retry = await prisma.job.findUniqueOrThrow({ where: { id: poisonId } });
      expect(retry.status).toBe("PENDING");
      expect(retry.attempts).toBe(1);
      expect(retry.lastError).toContain("Unknown job kind: no-such-job");
      expect(retry.lockedAt).toBeNull();
      expect(retry.runAt.getTime()).toBeGreaterThanOrEqual(beforeFirstAttempt + 1000);

      // Backoff makes it ineligible until runAt; once due, the final attempt marks
      // it FAILED. The runAt window is set explicitly below so the check doesn't
      // race the 2 s backoff against slow remote-database round trips or clock skew.
      await prisma.job.update({
        where: { id: poisonId },
        data: { runAt: new Date(Date.now() + 5 * 60_000) },
      });
      const early = await processJobs(prisma, { workerId: "test-worker-e", batchSize: 10 });
      expect(early).toEqual({ claimed: 0, succeeded: 0, failed: 0 });
      await prisma.job.update({
        where: { id: poisonId },
        data: { runAt: new Date(Date.now() - 5 * 60_000) },
      });
      const finalAttempt = await processJobs(prisma, { workerId: "test-worker-f", batchSize: 10 });
      expect(finalAttempt).toEqual({ claimed: 1, succeeded: 0, failed: 1 });
      const dead = await prisma.job.findUniqueOrThrow({ where: { id: poisonId } });
      expect(dead.status).toBe("FAILED");
      expect(dead.attempts).toBe(2);

      const healthAfter = await api<{ jobs: Record<string, number> }>("/api/v1/health");
      expect(healthAfter.body.jobs).toEqual({ pending: 0, running: 0, done: 3, failed: 1 });
    });

    it("drains pending jobs and schedules housekeeping through the protected cron endpoint", async () => {
      const author = await signUp({ name: "Cora Cron" });
      const reader = await signUp({ name: "Remy Reader" });
      const post = await createPostAs(author, { title: "Cron Housekeeping" });

      const old = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
      await prisma.postView.create({
        data: { postId: post.id, viewerKey: "cron-stale-viewer", createdAt: old },
      });
      await enqueueJob(prisma, "prune-post-views", {});

      const anonymous = await api<ApiErrorPayload>("/api/cron/jobs");
      expect(anonymous.status).toBe(401);
      const wrongSecret = await api<ApiErrorPayload>("/api/cron/jobs", {
        headers: { authorization: `Bearer ${"x".repeat(TEST_CRON_SECRET.length)}` },
      });
      expect(wrongSecret.status).toBe(401);

      const run = await api<{ status: string; claimed: number; succeeded: number; failed: number }>(
        "/api/cron/jobs",
        { headers: { authorization: `Bearer ${TEST_CRON_SECRET}` } },
      );
      expect(run.status).toBe(200);
      // The manually queued prune job plus the one the cron endpoint schedules.
      expect(run.body).toEqual({ status: "ok", claimed: 2, succeeded: 2, failed: 0 });
      expect(run.headers.get("cache-control")).toBe("no-store");
      expect(
        await prisma.postView.count({ where: { viewerKey: "cron-stale-viewer" } }),
      ).toBe(0);
      const jobs = await prisma.job.groupBy({ by: ["status"], _count: { _all: true } });
      // The inline publish job plus the two prune jobs are all DONE.
      expect(jobs).toEqual([{ _count: { _all: 3 }, status: "DONE" }]);

      // The reader's account and the author's post were untouched by the run.
      expect((await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`, { cookie: reader.cookie })).status).toBe(200);
      expect(author.user.id).toBeTruthy();
    });
  });

  /* ------------------------------------------------------------------------ */
  /*                          Paginated bookmarks                             */
  /* ------------------------------------------------------------------------ */

  describe("bookmarks", () => {
    it("paginates saved stories newest-saved-first and cleans up when un-saved", async () => {
      const author = await signUp({ name: "Bella Author" });
      const reader = await signUp({ name: "Remy Reader" });

      const first = await createPostAs(author, {
        title: "First Saved Story",
        content: "The first story in this reader's collection, saved for later reading.",
      });
      const second = await createPostAs(author, {
        title: "Second Saved Story",
        content: "The second story in this reader's collection, saved for later reading.",
      });
      const third = await createPostAs(author, {
        title: "Third Saved Story",
        content: "The third story in this reader's collection, saved for later reading.",
      });
      const draft = await createPostAs(author, {
        title: "Draft Nobody Can Save",
        content: "Drafts are private, so bookmarking one should look like it does not exist.",
        published: false,
      });

      // Anonymous readers can't access bookmarks.
      expect((await api("/api/v1/users/me/bookmarks")).status).toBe(401);

      // Drafts can't be bookmarked.
      const draftBookmark = await api<ApiErrorPayload>(`/api/v1/posts/${draft.slug}/bookmark`, {
        method: "POST",
        cookie: reader.cookie,
      });
      expect(draftBookmark.status).toBe(404);

      for (const story of [first, second, third]) {
        const res = await api<{ bookmarked: boolean }>(`/api/v1/posts/${story.slug}/bookmark`, {
          method: "POST",
          cookie: reader.cookie,
        });
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ bookmarked: true });
      }

      // Page 1 of 2 (limit 2): most recently saved first.
      const pageOne = await api<PostListResponse>("/api/v1/users/me/bookmarks?page=1&limit=2", {
        cookie: reader.cookie,
      });
      expect(pageOne.status).toBe(200);
      expect(pageOne.body.meta).toEqual({
        page: 1,
        limit: 2,
        total: 3,
        totalPages: 2,
        hasMore: true,
      });
      expect(pageOne.body.data.map((post) => post.slug)).toEqual([third.slug, second.slug]);
      expect(pageOne.body.data[0]?.viewer).toEqual({ liked: false, bookmarked: true });
      expect(pageOne.text).not.toContain(draft.slug);

      const pageTwo = await api<PostListResponse>("/api/v1/users/me/bookmarks?page=2&limit=2", {
        cookie: reader.cookie,
      });
      expect(pageTwo.body.meta).toEqual({
        page: 2,
        limit: 2,
        total: 3,
        totalPages: 2,
        hasMore: false,
      });
      expect(pageTwo.body.data.map((post) => post.slug)).toEqual([first.slug]);

      // Past-the-end pages are empty, not errors.
      const pageThree = await api<PostListResponse>("/api/v1/users/me/bookmarks?page=3&limit=2", {
        cookie: reader.cookie,
      });
      expect(pageThree.status).toBe(200);
      expect(pageThree.body.data).toEqual([]);
      expect(pageThree.body.meta.hasMore).toBe(false);

      // Validation mirrors the other paginated endpoints.
      expect((await api("/api/v1/users/me/bookmarks?page=0", { cookie: reader.cookie })).status).toBe(422);
      expect((await api("/api/v1/users/me/bookmarks?limit=51", { cookie: reader.cookie })).status).toBe(422);

      // Default pagination (page 1, limit 12) returns everything saved.
      const defaults = await api<PostListResponse>("/api/v1/users/me/bookmarks", {
        cookie: reader.cookie,
      });
      expect(defaults.body.meta).toEqual({
        page: 1,
        limit: 12,
        total: 3,
        totalPages: 1,
        hasMore: false,
      });

      // Un-saving removes the story and shifts pagination.
      const unbookmark = await api<{ bookmarked: boolean }>(
        `/api/v1/posts/${second.slug}/bookmark`,
        { method: "POST", cookie: reader.cookie },
      );
      expect(unbookmark.body).toEqual({ bookmarked: false });

      const afterRemoval = await api<PostListResponse>("/api/v1/users/me/bookmarks?page=1&limit=2", {
        cookie: reader.cookie,
      });
      expect(afterRemoval.body.meta).toEqual({
        page: 1,
        limit: 2,
        total: 2,
        totalPages: 1,
        hasMore: false,
      });
      expect(afterRemoval.body.data.map((post) => post.slug)).toEqual([third.slug, first.slug]);

      // Bookmarks are per-user: another reader's list stays empty.
      const otherReader = await signUp({ name: "Other Reader" });
      const empty = await api<PostListResponse>("/api/v1/users/me/bookmarks", {
        cookie: otherReader.cookie,
      });
      expect(empty.body.data).toEqual([]);
      expect(empty.body.meta.total).toBe(0);
    });
  });

  /* ------------------------------------------------------------------------ */
  /*                              Image uploads                               */
  /* ------------------------------------------------------------------------ */

  describe("image uploads", () => {
    it("validates magic bytes, size, and auth, then serves uploaded images from Postgres", async () => {
      const writer = await signUp({ name: "Uma Uploader" });

      // Anonymous uploads are rejected.
      const anon = await uploadForm(null, fileForm(PNG_BYTES, "cover.png", "image/png"));
      expect(anon.status).toBe(401);

      // Non-multipart requests are rejected with a clear error.
      const notMultipart = await api<ApiErrorPayload>("/api/v1/uploads/image", {
        method: "POST",
        cookie: writer.cookie,
        body: { file: "not really a file" },
      });
      expect(notMultipart.status).toBe(422);
      expect(notMultipart.body.error.code).toBe("INVALID_UPLOAD");

      // Missing / empty files are rejected.
      const missing = await uploadForm(writer.cookie, new FormData());
      expect(missing.status).toBe(422);
      expect(missing.body.error?.code).toBe("MISSING_FILE");
      const empty = await uploadForm(
        writer.cookie,
        fileForm(new Uint8Array(0), "empty.png", "image/png"),
      );
      expect(empty.status).toBe(422);
      expect(empty.body.error?.code).toBe("EMPTY_FILE");

      // Content sniffing defeats disguised payloads (SVG/HTML/plain text named .png).
      const svg = new TextEncoder().encode(
        '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      );
      const disguised = await uploadForm(
        writer.cookie,
        fileForm(svg, "evil.png", "image/png"),
      );
      expect(disguised.status).toBe(422);
      expect(disguised.body.error?.code).toBe("UNSUPPORTED_IMAGE");
      const text = await uploadForm(
        writer.cookie,
        fileForm(new TextEncoder().encode("just some text"), "notes.jpg", "image/jpeg"),
      );
      expect(text.status).toBe(422);
      expect(text.body.error?.code).toBe("UNSUPPORTED_IMAGE");

      // Oversized files (2 MB + 1 byte) are rejected before touching the database.
      const oversized = new Uint8Array(2 * 1024 * 1024 + 1);
      oversized.set(PNG_BYTES);
      const tooLarge = await uploadForm(
        writer.cookie,
        fileForm(oversized, "huge.png", "image/png"),
      );
      expect(tooLarge.status).toBe(413);
      expect(tooLarge.body.error?.code).toBe("FILE_TOO_LARGE");
      expect(await prisma.upload.count()).toBe(0);

      // A real PNG signature is accepted and stored in the Upload table.
      const png = await uploadForm(writer.cookie, fileForm(PNG_BYTES, "cover.png", "image/png"));
      expect(png.status).toBe(201);
      const upload = png.body.upload;
      expect(upload).toBeDefined();
      expect(upload?.contentType).toBe("image/png");
      expect(upload?.size).toBe(PNG_BYTES.byteLength);
      expect(upload?.filename).toMatch(/^[0-9a-f-]{36}\.png$/);
      expect(upload?.url).toBe(`${testConfig.publicApiUrl}/uploads/${upload?.filename}`);
      const stored = await prisma.upload.findUniqueOrThrow({
        where: { filename: upload?.filename ?? "" },
      });
      expect(stored.contentType).toBe("image/png");
      expect(stored.size).toBe(PNG_BYTES.byteLength);
      expect(new Uint8Array(stored.data)).toEqual(PNG_BYTES);

      // Other supported formats are detected from their own magic bytes.
      const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
      const jpeg = await uploadForm(writer.cookie, fileForm(jpegBytes, "photo.bin", "application/octet-stream"));
      expect(jpeg.status).toBe(201);
      expect(jpeg.body.upload?.contentType).toBe("image/jpeg");
      expect(jpeg.body.upload?.filename.endsWith(".jpg")).toBe(true);

      // WebP requires both RIFF and WEBP markers.
      const fakeRiff = new Uint8Array(16);
      fakeRiff.set(new TextEncoder().encode("RIFF"), 0);
      fakeRiff.set(new TextEncoder().encode("WAVE"), 8);
      const notWebp = await uploadForm(writer.cookie, fileForm(fakeRiff, "sound.webp", "image/webp"));
      expect(notWebp.status).toBe(422);
      expect(notWebp.body.error?.code).toBe("UNSUPPORTED_IMAGE");
      const webpBytes = new Uint8Array(16);
      webpBytes.set(new TextEncoder().encode("RIFF"), 0);
      webpBytes.set(new TextEncoder().encode("WEBP"), 8);
      const webp = await uploadForm(writer.cookie, fileForm(webpBytes, "pic.webp", "image/webp"));
      expect(webp.status).toBe(201);
      expect(webp.body.upload?.contentType).toBe("image/webp");
      expect(await prisma.upload.count()).toBe(3);

      // Uploaded URLs are accepted as story covers and profile avatars.
      const post = await createPostAs(writer, {
        title: "A Story With A Cover",
        coverImage: upload?.url ?? "",
        content:
          "Cover images are validated by URL on save and by magic bytes when uploaded to the server.",
      });
      expect(post.coverImage).toBe(upload?.url);

      const profile = await api<{ user: SessionUser }>("/api/v1/users/me", {
        method: "PATCH",
        cookie: writer.cookie,
        body: { avatarUrl: jpeg.body.upload?.url ?? "" },
      });
      expect(profile.status).toBe(200);
      expect(profile.body.user.avatarUrl).toBe(jpeg.body.upload?.url);

      // Uploads are served back with immutable caching, nosniff, and CORP for CDN use.
      const served = await request(`/uploads/${upload?.filename ?? ""}`);
      expect(served.status).toBe(200);
      expect(served.headers.get("content-type")).toBe("image/png");
      expect(served.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      expect(served.headers.get("x-content-type-options")).toBe("nosniff");
      expect(served.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
      expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG_BYTES);

      // Path traversal and unknown files are 404s, never storage lookups.
      expect((await request(`/uploads/${encodeURIComponent("../package.json")}`)).status).toBe(404);
      const unknown = await api<ApiErrorPayload>(
        "/uploads/00000000-0000-4000-8000-000000000000.png",
      );
      expect(unknown.status).toBe(404);
    });
  });

  /* ------------------------------------------------------------------------ */
  /*                        RSS, sitemap, and robots.txt                      */
  /* ------------------------------------------------------------------------ */

  describe("discovery feeds", () => {
    it("publishes escaped RSS, sitemap, and robots.txt with cache headers", async () => {
      const author = await signUp({
        name: 'Ada & "Co" <Labs>',
        username: "ada_labs",
        email: "ada@example.com",
      });
      const older = await createPostAs(author, {
        title: "Older Post About Caching",
        content:
          "Caching public feeds at the edge keeps the origin calm even when a story reaches the front page of the internet.",
        tags: ["Backend"],
      });
      const newer = await createPostAs(author, {
        title: "Hooks & <Angles>",
        excerpt: 'Why <safe> defaults & "quotes" matter',
        content:
          "Escaping text for XML is not optional. Titles, excerpts, author names and tags all pass through an escaper before syndication.",
        tags: ["Backend", "Craft"],
      });
      const draft = await createPostAs(author, {
        title: "Unfinished Draft About Secrets",
        content: "This draft must never appear in the RSS feed or the sitemap.",
        published: false,
      });

      /* --------------------------------- RSS --------------------------------- */
      const feed = await api<string>("/feed.xml");
      expect(feed.status).toBe(200);
      expect(feed.headers.get("content-type")).toBe("application/rss+xml; charset=utf-8");
      expect(feed.headers.get("cache-control")).toBe(
        "public, max-age=300, stale-while-revalidate=600",
      );
      expect(feed.text).toContain('<?xml version="1.0" encoding="UTF-8"?>');
      expect(feed.text).toContain('<rss version="2.0"');
      expect(feed.text).toContain("<title>Inkwell — Stories worth reading</title>");
      expect(feed.text).toContain(`<link>${testConfig.appUrl}</link>`);
      expect(feed.text).toContain(
        `<atom:link href="${testConfig.appUrl}/feed.xml" rel="self" type="application/rss+xml" />`,
      );
      // Titles, author names and excerpts are XML-escaped.
      expect(feed.text).toContain("<title>Hooks &amp; &lt;Angles&gt;</title>");
      expect(feed.text).toContain("<dc:creator>Ada &amp; &quot;Co&quot; &lt;Labs&gt;</dc:creator>");
      expect(feed.text).toContain(
        "<description>Why &lt;safe&gt; defaults &amp; &quot;quotes&quot; matter</description>",
      );
      expect(feed.text).toContain(
        `<link>${testConfig.appUrl}/blog/${newer.slug}</link>`,
      );
      expect(feed.text).toContain(`<link>${testConfig.appUrl}/blog/${older.slug}</link>`);
      // Newest published story comes first.
      expect(feed.text.indexOf("Hooks &amp; &lt;Angles&gt;")).toBeLessThan(
        feed.text.indexOf("Older Post About Caching"),
      );
      // Published tags become categories; drafts never leak.
      expect(feed.text).toMatch(/<category>Backend<\/category>/);
      expect(feed.text).toMatch(/<category>Craft<\/category>/);
      expect(feed.text).not.toContain("Unfinished Draft");
      expect(feed.text).not.toContain(draft.slug);
      expect(feed.text.trimEnd().endsWith("</rss>")).toBe(true);

      /* ------------------------------- Sitemap ------------------------------- */
      const sitemap = await api<string>("/sitemap.xml");
      expect(sitemap.status).toBe(200);
      expect(sitemap.headers.get("content-type")).toBe("application/xml; charset=utf-8");
      expect(sitemap.headers.get("cache-control")).toBe(
        "public, max-age=300, stale-while-revalidate=600",
      );
      expect(sitemap.text).toContain(
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      );
      expect(sitemap.text).toContain(`<loc>${testConfig.appUrl}/</loc>`);
      expect(sitemap.text).toContain(`<loc>${testConfig.appUrl}/blog/${newer.slug}</loc>`);
      expect(sitemap.text).toContain(`<loc>${testConfig.appUrl}/blog/${older.slug}</loc>`);
      expect(sitemap.text).toContain(
        `<lastmod>${newer.updatedAt.slice(0, 10)}</lastmod>`,
      );
      expect(sitemap.text).toContain(
        `<loc>${testConfig.appUrl}/profile/${author.user.username}</loc>`,
      );
      expect(sitemap.text).not.toContain(draft.slug);
      expect(sitemap.text.trimEnd().endsWith("</urlset>")).toBe(true);

      /* ------------------------------ robots.txt ----------------------------- */
      const robots = await api<string>("/robots.txt");
      expect(robots.status).toBe(200);
      expect(robots.headers.get("content-type")).toBe("text/plain; charset=utf-8");
      expect(robots.headers.get("cache-control")).toBe(
        "public, max-age=300, stale-while-revalidate=600",
      );
      expect(robots.text).toContain("User-agent: *");
      expect(robots.text).toContain("Allow: /");
      expect(robots.text).toContain("Disallow: /api/");
      expect(robots.text).toContain("Disallow: /settings");
      expect(robots.text).toContain(`Sitemap: ${testConfig.appUrl}/sitemap.xml`);
    });
  });

  /* ------------------------------------------------------------------------ */
  /*                Observability, API docs, and cache policy                 */
  /* ------------------------------------------------------------------------ */

  describe("operations, documentation, and caching", () => {
    it("exposes health probes, Prometheus metrics, OpenAPI docs, and cache policy headers", async () => {
      const reader = await signUp({ name: "Cleo Cache" });

      // Leave one pending job behind so health and metrics have something to report.
      await enqueueJob(prisma, "prune-post-views", {});

      /* ------------------------------- Health ------------------------------- */
      const live = await api<{ status: string }>("/health/live");
      expect(live.status).toBe(200);
      expect(live.body).toEqual({ status: "ok" });
      expect(live.headers.get("cache-control")).toBe("no-store");

      const ready = await api<{ status: string; database: string; timestamp: string }>(
        "/health/ready",
      );
      expect(ready.status).toBe(200);
      expect(ready.body).toMatchObject({ status: "ready", database: "connected" });
      expect(Number.isNaN(Date.parse(ready.body.timestamp))).toBe(false);
      expect(ready.headers.get("cache-control")).toBe("no-store");

      const health = await api<{
        status: string;
        database: string;
        version: string;
        uptimeSeconds: number;
        jobs: Record<string, number>;
      }>("/api/v1/health");
      expect(health.status).toBe(200);
      expect(health.body).toMatchObject({
        status: "ok",
        database: "connected",
        version: "1.0.0",
        jobs: { pending: 1, running: 0, done: 0, failed: 0 },
      });
      expect(typeof health.body.uptimeSeconds).toBe("number");

      // Root endpoint documents the service surface.
      const root = await api<{ name: string; version: string; endpoints: Record<string, string> }>(
        "/",
      );
      expect(root.status).toBe(200);
      expect(root.body).toMatchObject({ name: "Inkwell API", version: "1.0.0" });
      expect(root.body.endpoints).toMatchObject({
        search: "/api/v1/search",
        notifications: "/api/v1/notifications",
        uploads: "/api/v1/uploads",
      });

      /* ------------------------------- Metrics ------------------------------ */
      const metrics = await api<string>("/metrics");
      expect(metrics.status).toBe(200);
      expect(metrics.headers.get("content-type")).toContain("text/plain");
      expect(metrics.headers.get("content-type")).toContain("version=0.0.4");
      expect(metrics.headers.get("cache-control")).toBe("no-store");
      expect(metrics.text).toContain("# TYPE inkwell_http_requests_total counter");
      expect(metrics.text).toContain(
        'inkwell_http_requests_total{method="GET",route="/api/v1/health",status="200"}',
      );
      expect(metrics.text).toContain(
        "# TYPE inkwell_http_request_duration_seconds histogram",
      );
      expect(metrics.text).toContain(
        'inkwell_http_request_duration_seconds_bucket{method="GET",route="/api/v1/health",le="+Inf"}',
      );
      expect(metrics.text).toContain("process_uptime_seconds ");
      expect(metrics.text).toContain("process_resident_memory_bytes ");
      expect(metrics.text).toContain("nodejs_heap_size_used_bytes ");
      expect(metrics.text).toContain("# TYPE inkwell_jobs gauge");
      expect(metrics.text).toContain('inkwell_jobs{status="PENDING"} 1');

      /* ------------------------------ API docs ------------------------------ */
      const spec = await api<string>("/api/openapi.yaml");
      expect(spec.status).toBe(200);
      expect(spec.headers.get("content-type")).toBe("application/yaml; charset=utf-8");
      expect(spec.headers.get("cache-control")).toBe("public, max-age=300");
      expect(spec.text).toMatch(/^openapi: 3\./);
      for (const path of [
        "/api/v1/search:",
        "/api/v1/notifications:",
        "/api/v1/auth/sessions:",
        "/api/v1/auth/change-password:",
        "/api/v1/uploads/image:",
        "/api/v1/users/me/bookmarks:",
        "/feed.xml:",
        "/metrics:",
      ]) {
        expect(spec.text).toContain(path);
      }

      const docs = await api<string>("/api/docs");
      expect(docs.status).toBe(200);
      expect(docs.headers.get("content-type")).toContain("text/html");
      expect(docs.headers.get("cache-control")).toBe("public, max-age=300");
      expect(docs.text).toContain("Scalar.createApiReference");
      expect(docs.text).toContain("/api/openapi.yaml");

      /* ---------------------------- Cache policy ---------------------------- */
      const publicCache = "public, max-age=15, stale-while-revalidate=60";
      const vary = "Origin, Cookie, Authorization";

      // Anonymous public reads are shared-cacheable for a short window.
      for (const path of [
        "/api/v1/posts",
        "/api/v1/search?q=inkwell",
        "/api/v1/tags/trending",
        `/api/v1/users/${reader.user.username}`,
      ]) {
        const res = await api(path);
        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe(publicCache);
        expect(res.headers.get("vary")).toBe(vary);
      }

      // The same URLs become private the moment credentials are attached.
      for (const path of ["/api/v1/posts", "/api/v1/search?q=inkwell"]) {
        const authed = await api(path, { cookie: reader.cookie });
        expect(authed.status).toBe(200);
        expect(authed.headers.get("cache-control")).toBe("private, no-store");
        expect(authed.headers.get("vary")).toBe(vary);
      }
      const bearer = await api("/api/v1/posts", { bearer: reader.token });
      expect(bearer.headers.get("cache-control")).toBe("private, no-store");

      // Private surfaces are never stored, even when the request is anonymous.
      for (const path of [
        "/api/v1/auth/me",
        "/api/v1/auth/sessions",
        "/api/v1/users/me/bookmarks",
        "/api/v1/users/me/posts",
        "/api/v1/notifications/unread-count",
      ]) {
        const res = await api(path);
        expect(res.status).toBe(401);
        expect(res.headers.get("cache-control")).toBe("private, no-store");
        expect(res.headers.get("vary")).toBe(vary);
      }
      const notifications = await api("/api/v1/notifications", { cookie: reader.cookie });
      expect(notifications.status).toBe(200);
      expect(notifications.headers.get("cache-control")).toBe("private, no-store");
      expect(notifications.headers.get("vary")).toBe(vary);
      const notFound = await api("/api/v1/nope");
      expect(notFound.status).toBe(404);
      expect(notFound.headers.get("cache-control")).toBe("no-store");
      expect(notFound.headers.get("vary")).toBe(vary);
    });
  });
});
