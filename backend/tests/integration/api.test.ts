import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type {
  ApiErrorPayload,
  CommentListResponse,
  CommentNode,
  PostDetail,
  PostListResponse,
  SessionUser,
  TrendingTag,
  UserProfileResponse,
  UserStatsResponse,
} from "@inkwell/common";
import {
  api,
  closeTestServer,
  createPostAs,
  prisma,
  request,
  resetDatabase,
  signUp,
  testConfig,
} from "./helpers";

describe("Inkwell API", () => {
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
  /*                         Service metadata & middleware                      */
  /* ------------------------------------------------------------------------ */

  describe("service metadata and middleware", () => {
    it("reports a healthy service and connected database", async () => {
      const res = await api<{ status: string; database: string; timestamp: string }>(
        "/api/v1/health",
      );
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: "ok", database: "connected" });
      expect(Number.isNaN(Date.parse(res.body.timestamp))).toBe(false);
      expect(res.headers.get("x-request-id")).toBeTruthy();
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    });

    it("echoes a client-provided request id", async () => {
      const res = await api("/api/v1/health", {
        headers: { "x-request-id": "test-request-123" },
      });
      expect(res.headers.get("x-request-id")).toBe("test-request-123");
    });

    it("returns a consistent error envelope for unknown routes", async () => {
      const res = await api<ApiErrorPayload>("/api/v1/does-not-exist");
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("ROUTE_NOT_FOUND");
      expect(res.body.error.message).toBeTruthy();
    });

    it("allows credentialed CORS only for configured origins", async () => {
      const allowed = await request("/api/v1/posts", {
        method: "OPTIONS",
        headers: {
          Origin: "http://localhost:5173",
          "Access-Control-Request-Method": "GET",
        },
      });
      expect(allowed.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
      expect(allowed.headers.get("access-control-allow-credentials")).toBe("true");

      const blocked = await request("/api/v1/posts", {
        method: "OPTIONS",
        headers: {
          Origin: "https://evil.example",
          "Access-Control-Request-Method": "GET",
        },
      });
      expect(blocked.headers.get("access-control-allow-origin")).toBeNull();
    });

    it("rejects request bodies larger than 1 MB", async () => {
      const res = await api<ApiErrorPayload>("/api/v1/auth/signin", {
        method: "POST",
        rawBody: "x".repeat(1024 * 1024 + 128),
      });
      expect(res.status).toBe(413);
      expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
    });
  });

  /* ------------------------------------------------------------------------ */
  /*                               Authentication                               */
  /* ------------------------------------------------------------------------ */

  describe("authentication", () => {
    it("signs up a writer, normalizes identity fields, and sets a hardened session cookie", async () => {
      const res = await api<{ user: SessionUser }>("/api/v1/auth/signup", {
        method: "POST",
        body: {
          name: "  Maya Chen  ",
          username: "  Maya_Chen  ",
          email: "  Maya@Inkwell.DEV ",
          password: "password123",
        },
      });

      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({
        name: "Maya Chen",
        username: "maya_chen",
        email: "maya@inkwell.dev",
        bio: "",
        avatarUrl: null,
      });
      expect(res.body.user.id).toBeTruthy();
      expect(Number.isNaN(Date.parse(res.body.user.createdAt))).toBe(false);
      expect(JSON.stringify(res.body)).not.toContain("passwordHash");

      const setCookie = res.headers.get("set-cookie") ?? "";
      expect(setCookie).toMatch(/^inkwell_session=[^;]+/);
      expect(setCookie).toContain("HttpOnly");
      expect(setCookie).toContain("Path=/");
      expect(setCookie).toContain("SameSite=Lax");
      expect(setCookie).toContain(`Max-Age=${7 * 24 * 60 * 60}`);
      expect(setCookie).not.toContain("Secure");

      const stored = await prisma.user.findUniqueOrThrow({
        where: { email: "maya@inkwell.dev" },
        select: { passwordHash: true },
      });
      expect(stored.passwordHash).not.toBe("password123");
      // The cost factor comes from BCRYPT_ROUNDS (config tests enforce the
      // default of 12 and a minimum of 12 in production; test runs use 4).
      expect(stored.passwordHash).toMatch(
        new RegExp(`^\\$2[aby]\\$${String(testConfig.bcryptRounds).padStart(2, "0")}\\$`),
      );
    });

    it("returns the current user for a valid cookie or bearer token", async () => {
      const writer = await signUp({ name: "Session Tester" });

      const viaCookie = await api<{ user: SessionUser }>("/api/v1/auth/me", {
        cookie: writer.cookie,
      });
      expect(viaCookie.status).toBe(200);
      expect(viaCookie.body.user.id).toBe(writer.user.id);

      const viaBearer = await api<{ user: SessionUser }>("/api/v1/auth/me", {
        bearer: writer.token,
      });
      expect(viaBearer.status).toBe(200);
      expect(viaBearer.body.user.id).toBe(writer.user.id);

      const anonymous = await api<ApiErrorPayload>("/api/v1/auth/me");
      expect(anonymous.status).toBe(401);
      expect(anonymous.body.error.code).toBe("UNAUTHORIZED");

      const tampered = await api<ApiErrorPayload>("/api/v1/auth/me", {
        bearer: `${writer.token.slice(0, -4)}aaaa`,
      });
      expect(tampered.status).toBe(401);
    });

    it("rejects duplicate emails and usernames with specific conflict codes", async () => {
      await signUp({ email: "taken@example.com", username: "taken_name" });

      const sameEmail = await api<ApiErrorPayload>("/api/v1/auth/signup", {
        method: "POST",
        body: {
          name: "Another Person",
          username: "other_name",
          email: "TAKEN@example.com",
          password: "password123",
        },
      });
      expect(sameEmail.status).toBe(409);
      expect(sameEmail.body.error.code).toBe("EMAIL_TAKEN");

      const sameUsername = await api<ApiErrorPayload>("/api/v1/auth/signup", {
        method: "POST",
        body: {
          name: "Another Person",
          username: "taken_name",
          email: "other@example.com",
          password: "password123",
        },
      });
      expect(sameUsername.status).toBe(409);
      expect(sameUsername.body.error.code).toBe("USERNAME_TAKEN");
    });

    it("validates signup input and returns field-level details", async () => {
      const res = await api<ApiErrorPayload>("/api/v1/auth/signup", {
        method: "POST",
        body: {
          name: "A",
          username: "No Spaces!",
          email: "not-an-email",
          password: "short",
        },
      });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
      const paths = (res.body.error.details ?? []).map((detail) => detail.path);
      expect(paths).toEqual(expect.arrayContaining(["name", "username", "email", "password"]));
      expect(await prisma.user.count()).toBe(0);
    });

    it("rejects malformed JSON bodies", async () => {
      const res = await api<ApiErrorPayload>("/api/v1/auth/signup", {
        method: "POST",
        rawBody: '{"name": "Broken"',
      });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("INVALID_JSON");
    });

    it("signs in with valid credentials and rejects bad ones with the same generic error", async () => {
      const writer = await signUp({
        name: "Maya Chen",
        email: "maya@inkwell.dev",
        username: "maya_chen",
      });

      const ok = await api<{ user: SessionUser }>("/api/v1/auth/signin", {
        method: "POST",
        body: { email: "  MAYA@inkwell.dev ", password: writer.password },
      });
      expect(ok.status).toBe(200);
      expect(ok.body.user.id).toBe(writer.user.id);
      expect(ok.body.user.email).toBe("maya@inkwell.dev");
      expect(ok.headers.get("set-cookie")).toContain("inkwell_session=");

      const wrongPassword = await api<ApiErrorPayload>("/api/v1/auth/signin", {
        method: "POST",
        body: { email: "maya@inkwell.dev", password: "not-the-password" },
      });
      expect(wrongPassword.status).toBe(401);
      expect(wrongPassword.body.error.code).toBe("INVALID_CREDENTIALS");
      expect(wrongPassword.body.error.message).toBe("Email or password is incorrect.");

      const unknownEmail = await api<ApiErrorPayload>("/api/v1/auth/signin", {
        method: "POST",
        body: { email: "nobody@inkwell.dev", password: "password123" },
      });
      expect(unknownEmail.status).toBe(401);
      expect(unknownEmail.body.error.code).toBe("INVALID_CREDENTIALS");
      expect(unknownEmail.body.error.message).toBe(wrongPassword.body.error.message);
    });

    it("clears the session cookie on sign out", async () => {
      const writer = await signUp();
      const res = await api("/api/v1/auth/signout", {
        method: "POST",
        cookie: writer.cookie,
      });
      expect(res.status).toBe(204);
      const setCookie = res.headers.get("set-cookie") ?? "";
      expect(setCookie).toMatch(/^inkwell_session=;/);
      expect(setCookie).toMatch(/Max-Age=0/i);
    });

    it("blocks cookie-authenticated mutations from untrusted origins", async () => {
      const writer = await signUp();
      const payload = {
        title: "Cross-Origin Request",
        content: "A long enough story body for testing the origin check.",
        published: true,
      };

      const evil = await api<ApiErrorPayload>("/api/v1/posts", {
        method: "POST",
        cookie: writer.cookie,
        origin: "https://evil.example",
        body: payload,
      });
      expect(evil.status).toBe(403);
      expect(evil.body.error.code).toBe("FORBIDDEN");
      expect(await prisma.post.count()).toBe(0);

      const trusted = await api<{ post: PostDetail }>("/api/v1/posts", {
        method: "POST",
        cookie: writer.cookie,
        origin: "http://localhost:5173",
        body: payload,
      });
      expect(trusted.status).toBe(201);

      // Requests without an Origin header (curl, server-to-server) are allowed.
      const noOrigin = await api<{ post: PostDetail }>("/api/v1/posts", {
        method: "POST",
        cookie: writer.cookie,
        body: { ...payload, title: "No Origin Header" },
      });
      expect(noOrigin.status).toBe(201);

      // Bearer tokens are not ambient credentials, so the origin check does not apply.
      const bearer = await api<{ post: PostDetail }>("/api/v1/posts", {
        method: "POST",
        bearer: writer.token,
        origin: "https://evil.example",
        body: { ...payload, title: "Bearer Request" },
      });
      expect(bearer.status).toBe(201);
    });
  });

  /* ------------------------------------------------------------------------ */
  /*                       Stories: authoring and lifecycle                    */
  /* ------------------------------------------------------------------------ */

  describe("stories: authoring, privacy, and lifecycle", () => {
    it("creates a draft with derived metadata and normalized tags", async () => {
      const writer = await signUp({ name: "Maya Chen" });
      const res = await api<{ post: PostDetail }>("/api/v1/posts", {
        method: "POST",
        cookie: writer.cookie,
        body: {
          title: "Designing Calm Interfaces",
          content: "A short draft.",
          excerpt: "",
          coverImage: "",
          tags: ["Design Systems", "design systems", "Testing"],
          published: false,
        },
      });

      expect(res.status).toBe(201);
      const post = res.body.post;
      expect(post).toMatchObject({
        title: "Designing Calm Interfaces",
        content: "A short draft.",
        published: false,
        publishedAt: null,
        excerpt: "A short draft.",
        readingTime: 1,
        coverImage: null,
      });
      expect(post.slug).toMatch(/^designing-calm-interfaces-[0-9a-f]{6}$/);
      expect(post.tags.map((tag) => tag.slug).sort()).toEqual(["design-systems", "testing"]);
      expect(post.tags.find((tag) => tag.slug === "design-systems")?.name).toBe("Design Systems");
      expect(post.author).toMatchObject({
        id: writer.user.id,
        name: "Maya Chen",
        username: writer.user.username,
        avatarUrl: null,
      });
      expect(post.stats).toEqual({ likes: 0, comments: 0, views: 0 });
      expect(post.viewer).toEqual({ liked: false, bookmarked: false });
    });

    it("keeps drafts private to their author", async () => {
      const author = await signUp({ name: "Author One" });
      const other = await signUp({ name: "Other Writer" });
      const draft = await createPostAs(author, {
        title: "Private Draft",
        content: "Not ready yet.",
        published: false,
      });

      const asAnonymous = await api<ApiErrorPayload>(`/api/v1/posts/${draft.slug}`);
      expect(asAnonymous.status).toBe(404);
      expect(asAnonymous.body.error.code).toBe("NOT_FOUND");

      const asOther = await api<ApiErrorPayload>(`/api/v1/posts/${draft.slug}`, {
        cookie: other.cookie,
      });
      expect(asOther.status).toBe(404);

      const asAuthor = await api<{ post: PostDetail }>(`/api/v1/posts/${draft.slug}`, {
        cookie: author.cookie,
      });
      expect(asAuthor.status).toBe(200);
      expect(asAuthor.body.post.published).toBe(false);

      const list = await api<PostListResponse>("/api/v1/posts");
      expect(list.body.meta.total).toBe(0);
      expect(list.body.data).toEqual([]);

      const listAsAuthor = await api<PostListResponse>("/api/v1/posts", {
        cookie: author.cookie,
      });
      expect(listAsAuthor.body.meta.total).toBe(0);
    });

    it("enforces ownership on update and delete", async () => {
      const author = await signUp();
      const stranger = await signUp();
      const post = await createPostAs(author, { title: "Owned Story" });

      const update = await api<ApiErrorPayload>(`/api/v1/posts/${post.slug}`, {
        method: "PUT",
        cookie: stranger.cookie,
        body: { title: "Hijacked" },
      });
      expect(update.status).toBe(403);
      expect(update.body.error.code).toBe("FORBIDDEN");

      const del = await api<ApiErrorPayload>(`/api/v1/posts/${post.slug}`, {
        method: "DELETE",
        cookie: stranger.cookie,
      });
      expect(del.status).toBe(403);

      const anonymousDelete = await api<ApiErrorPayload>(`/api/v1/posts/${post.slug}`, {
        method: "DELETE",
      });
      expect(anonymousDelete.status).toBe(401);

      const unchanged = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`);
      expect(unchanged.body.post.title).toBe("Owned Story");
    });

    it("requires enough story before publishing and recalculates metadata", async () => {
      const writer = await signUp();
      const draft = await createPostAs(writer, {
        title: "Growing Essay",
        content: "Too short.",
        published: false,
      });

      const tooShort = await api<ApiErrorPayload>(`/api/v1/posts/${draft.slug}`, {
        method: "PUT",
        cookie: writer.cookie,
        body: { published: true },
      });
      expect(tooShort.status).toBe(422);
      expect(tooShort.body.error.code).toBe("STORY_NOT_READY");
      expect(tooShort.body.error.details?.[0]?.path).toBe("content");

      const bodyText =
        `${Array.from({ length: 450 }, (_, index) => `word${index}`).join(" ")}\n\n` +
        `\`\`\`js\n${"const hidden = true;\n".repeat(50)}\`\`\``;
      const published = await api<{ post: PostDetail }>(`/api/v1/posts/${draft.slug}`, {
        method: "PUT",
        cookie: writer.cookie,
        body: { published: true, content: bodyText },
      });
      expect(published.status).toBe(200);
      const post = published.body.post;
      expect(post.published).toBe(true);
      expect(post.publishedAt).toBeTruthy();
      expect(post.readingTime).toBe(3);
      expect(post.excerpt.startsWith("word0 word1")).toBe(true);
      expect(post.excerpt.endsWith("…")).toBe(true);

      const tinyTitle = await createPostAs(writer, {
        title: "A",
        content: "Plenty of words to qualify as real story content here.",
        published: false,
      });
      const rejectedTitle = await api<ApiErrorPayload>(`/api/v1/posts/${tinyTitle.slug}`, {
        method: "PUT",
        cookie: writer.cookie,
        body: { published: true },
      });
      expect(rejectedTitle.status).toBe(422);
      expect(rejectedTitle.body.error.details?.[0]?.path).toBe("title");
    });

    it("publishes publicly, counts views only for readers, and can be unpublished again", async () => {
      const author = await signUp();
      const reader = await signUp();
      const post = await createPostAs(author, { title: "Counting Views" });

      const firstView = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`);
      expect(firstView.status).toBe(200);
      expect(firstView.body.post.stats.views).toBe(1);

      const readerView = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`, {
        cookie: reader.cookie,
      });
      expect(readerView.body.post.stats.views).toBe(2);
      expect(readerView.body.post.viewer).toEqual({ liked: false, bookmarked: false });

      const authorView = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`, {
        cookie: author.cookie,
      });
      expect(authorView.body.post.stats.views).toBe(2);

      const list = await api<PostListResponse>("/api/v1/posts");
      expect(list.body.data.find((item) => item.slug === post.slug)?.stats.views).toBe(2);

      const unpublished = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`, {
        method: "PUT",
        cookie: author.cookie,
        body: { published: false },
      });
      expect(unpublished.status).toBe(200);
      expect(unpublished.body.post.published).toBe(false);
      expect(unpublished.body.post.publishedAt).toBeNull();

      const publicAfter = await api<ApiErrorPayload>(`/api/v1/posts/${post.slug}`);
      expect(publicAfter.status).toBe(404);

      const republished = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`, {
        method: "PUT",
        cookie: author.cookie,
        body: { published: true },
      });
      expect(republished.body.post.published).toBe(true);
      expect(republished.body.post.publishedAt).toBeTruthy();
    });

    it("updates tags, excerpt, and cover art, then deletes a story permanently", async () => {
      const author = await signUp();
      const post = await createPostAs(author, {
        title: "Editable Story",
        tags: ["Old Tag"],
        coverImage: "https://example.com/old.jpg",
        excerpt: "",
      });
      expect(post.coverImage).toBe("https://example.com/old.jpg");

      const updated = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`, {
        method: "PUT",
        cookie: author.cookie,
        body: {
          title: "Edited Story",
          tags: ["Fresh Tag", "Another Tag"],
          excerpt: "A hand-written excerpt.",
          coverImage: "",
        },
      });
      expect(updated.status).toBe(200);
      expect(updated.body.post.title).toBe("Edited Story");
      expect(updated.body.post.slug).toBe(post.slug);
      expect(updated.body.post.excerpt).toBe("A hand-written excerpt.");
      expect(updated.body.post.coverImage).toBeNull();
      expect(updated.body.post.tags.map((tag) => tag.slug).sort()).toEqual([
        "another-tag",
        "fresh-tag",
      ]);

      const regenerated = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`, {
        method: "PUT",
        cookie: author.cookie,
        body: { excerpt: "" },
      });
      expect(regenerated.body.post.excerpt.length).toBeGreaterThan(0);
      expect(regenerated.body.post.excerpt).not.toBe("A hand-written excerpt.");

      const invalidUpdate = await api<ApiErrorPayload>(`/api/v1/posts/${post.slug}`, {
        method: "PUT",
        cookie: author.cookie,
        body: {},
      });
      expect(invalidUpdate.status).toBe(422);
      expect(invalidUpdate.body.error.code).toBe("VALIDATION_ERROR");

      const deleted = await api(`/api/v1/posts/${post.slug}`, {
        method: "DELETE",
        cookie: author.cookie,
      });
      expect(deleted.status).toBe(204);
      expect((await api(`/api/v1/posts/${post.slug}`)).status).toBe(404);
      expect((await api<PostListResponse>("/api/v1/posts")).body.meta.total).toBe(0);
    });

    it("validates story input and requires authentication to create", async () => {
      const writer = await signUp();
      const res = await api<ApiErrorPayload>("/api/v1/posts", {
        method: "POST",
        cookie: writer.cookie,
        body: {
          title: "   ",
          tags: ["one", "two", "three", "four", "five", "six"],
          coverImage: "javascript:alert(1)",
          published: false,
        },
      });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
      const paths = (res.body.error.details ?? []).map((detail) => detail.path);
      expect(paths).toEqual(expect.arrayContaining(["title", "tags", "coverImage"]));

      const anonymous = await api<ApiErrorPayload>("/api/v1/posts", {
        method: "POST",
        body: {
          title: "Valid Title",
          content: "Long enough content for an anonymous attempt.",
          published: true,
        },
      });
      expect(anonymous.status).toBe(401);
      expect(anonymous.body.error.code).toBe("UNAUTHORIZED");
    });
  });

  /* ------------------------------------------------------------------------ */
  /*                             Feeds and discovery                           */
  /* ------------------------------------------------------------------------ */

  describe("feeds: latest, trending, search, tags, author, following", () => {
    async function seedFeed() {
      const alice = await signUp({ name: "Alice Authorson" });
      const bob = await signUp({ name: "Bob Builder" });
      const cara = await signUp({ name: "Cara Coder" });

      const calm = await createPostAs(alice, {
        title: "Designing Calm Interfaces",
        content:
          "A gentle essay about whitespace, rhythm, and restraint in product design.",
        tags: ["Design", "Product"],
      });
      const rust = await createPostAs(bob, {
        title: "Rust for JavaScript Developers",
        content:
          "Ferris the crab explains ownership without the fear. A practical bridge from JavaScript.",
        tags: ["Engineering"],
      });
      const secretDraft = await createPostAs(cara, {
        title: "Cara's Secret Draft",
        content: "Nothing to see here yet — still drafting the opening paragraphs.",
        tags: ["Design", "Secret"],
        published: false,
      });

      for (const fan of [bob, cara]) {
        const like = await api<{ liked: boolean; likeCount: number }>(
          `/api/v1/posts/${calm.slug}/like`,
          { method: "POST", cookie: fan.cookie },
        );
        expect(like.body.liked).toBe(true);
      }
      const aliceLike = await api<{ liked: boolean; likeCount: number }>(
        `/api/v1/posts/${rust.slug}/like`,
        { method: "POST", cookie: alice.cookie },
      );
      expect(aliceLike.body).toEqual({ liked: true, likeCount: 1 });

      return { alice, bob, cara, calm, rust, secretDraft };
    }

    it("orders the latest feed by publish time and paginates", async () => {
      const { calm, rust } = await seedFeed();

      const firstPage = await api<PostListResponse>("/api/v1/posts?limit=1&page=1");
      expect(firstPage.status).toBe(200);
      expect(firstPage.body.data.map((post) => post.slug)).toEqual([rust.slug]);
      expect(firstPage.body.meta).toEqual({
        page: 1,
        limit: 1,
        total: 2,
        totalPages: 2,
        hasMore: true,
      });

      const secondPage = await api<PostListResponse>("/api/v1/posts?limit=1&page=2");
      expect(secondPage.body.data.map((post) => post.slug)).toEqual([calm.slug]);
      expect(secondPage.body.meta).toEqual({
        page: 2,
        limit: 1,
        total: 2,
        totalPages: 2,
        hasMore: false,
      });

      const beyond = await api<PostListResponse>("/api/v1/posts?limit=1&page=5");
      expect(beyond.body.data).toEqual([]);
      expect(beyond.body.meta.total).toBe(2);
      expect(beyond.body.meta.hasMore).toBe(false);

      const defaults = await api<PostListResponse>("/api/v1/posts");
      expect(defaults.body.data.map((post) => post.slug)).toEqual([rust.slug, calm.slug]);
      expect(defaults.body.meta).toMatchObject({ page: 1, limit: 8, total: 2 });
    });

    it("orders the trending feed by appreciations", async () => {
      const { calm, rust } = await seedFeed();
      const res = await api<PostListResponse>("/api/v1/posts?tab=trending");
      expect(res.status).toBe(200);
      expect(res.body.data.map((post) => post.slug)).toEqual([calm.slug, rust.slug]);
      expect(res.body.data.map((post) => post.stats.likes)).toEqual([2, 1]);
      expect(res.body.meta.total).toBe(2);
    });

    it("filters by search phrase, tag, author, and combinations", async () => {
      const { bob, calm, rust } = await seedFeed();
      const fetchList = (query: string) =>
        api<PostListResponse>(`/api/v1/posts?${query}`);

      const byContent = await fetchList("q=Ferris");
      expect(byContent.body.data.map((post) => post.slug)).toEqual([rust.slug]);

      const byAuthorName = await fetchList(`q=${encodeURIComponent("Alice Authorson")}`);
      expect(byAuthorName.body.data.map((post) => post.slug)).toEqual([calm.slug]);

      const byLowercaseName = await fetchList("q=alice");
      expect(byLowercaseName.body.data.map((post) => post.slug)).toEqual([calm.slug]);

      const byTag = await fetchList("tag=Design");
      expect(byTag.body.data.map((post) => post.slug)).toEqual([calm.slug]);

      // Tag filters are normalized like slugs: casing and padding do not matter.
      const byLooseTag = await fetchList(`tag=${encodeURIComponent("  DESIGN  ")}`);
      expect(byLooseTag.body.data.map((post) => post.slug)).toEqual([calm.slug]);

      const byOtherTag = await fetchList("tag=engineering");
      expect(byOtherTag.body.data.map((post) => post.slug)).toEqual([rust.slug]);

      const byAuthor = await fetchList(`author=${bob.user.username}`);
      expect(byAuthor.body.data.map((post) => post.slug)).toEqual([rust.slug]);

      const combined = await fetchList("q=designing&tag=product");
      expect(combined.body.data.map((post) => post.slug)).toEqual([calm.slug]);

      const noMatch = await fetchList("q=nonexistentphrase");
      expect(noMatch.body.data).toEqual([]);
      expect(noMatch.body.meta.total).toBe(0);

      // Drafts never surface in public search, even when the words match.
      const drafts = await fetchList("q=secret");
      expect(drafts.body.data).toEqual([]);
      expect(drafts.body.meta.total).toBe(0);

      const tagOnDraftOnly = await fetchList("tag=secret");
      expect(tagOnDraftOnly.body.data).toEqual([]);
    });

    it("builds a following feed for signed-in readers only", async () => {
      const { alice, bob, cara, calm, rust } = await seedFeed();
      const bobDraft = await createPostAs(bob, {
        title: "Bob's Unfinished Draft",
        published: false,
      });

      const anonymous = await api<ApiErrorPayload>("/api/v1/posts?tab=following");
      expect(anonymous.status).toBe(401);
      expect(anonymous.body.error.code).toBe("UNAUTHORIZED");

      const emptyFeed = await api<PostListResponse>("/api/v1/posts?tab=following", {
        cookie: alice.cookie,
      });
      expect(emptyFeed.status).toBe(200);
      expect(emptyFeed.body.data).toEqual([]);

      const follow = await api<{ following: boolean; followerCount: number }>(
        `/api/v1/users/${bob.user.username}/follow`,
        { method: "POST", cookie: alice.cookie },
      );
      expect(follow.status).toBe(200);
      expect(follow.body).toEqual({ following: true, followerCount: 1 });

      const feed = await api<PostListResponse>("/api/v1/posts?tab=following", {
        cookie: alice.cookie,
      });
      expect(feed.body.data.map((post) => post.slug)).toEqual([rust.slug]);
      expect(feed.body.data.some((post) => post.slug === calm.slug)).toBe(false);
      expect(feed.body.data.some((post) => post.slug === bobDraft.slug)).toBe(false);

      // Cara follows Bob too, but Bob still follows nobody.
      await api(`/api/v1/users/${bob.user.username}/follow`, {
        method: "POST",
        cookie: cara.cookie,
      });
      const bobFeed = await api<PostListResponse>("/api/v1/posts?tab=following", {
        cookie: bob.cookie,
      });
      expect(bobFeed.body.data).toEqual([]);

      const aliceAgain = await api<PostListResponse>("/api/v1/posts?tab=following", {
        cookie: alice.cookie,
      });
      expect(aliceAgain.body.data.map((post) => post.slug)).toEqual([rust.slug]);

      const unfollow = await api<{ following: boolean; followerCount: number }>(
        `/api/v1/users/${bob.user.username}/follow`,
        { method: "POST", cookie: alice.cookie },
      );
      expect(unfollow.body).toEqual({ following: false, followerCount: 1 });

      const afterUnfollow = await api<PostListResponse>("/api/v1/posts?tab=following", {
        cookie: alice.cookie,
      });
      expect(afterUnfollow.body.data).toEqual([]);
    });
  });

  /* ------------------------------------------------------------------------ */
  /*                         Appreciations & reading list                      */
  /* ------------------------------------------------------------------------ */

  describe("appreciations and reading list", () => {
    it("toggles likes and keeps counts consistent per viewer", async () => {
      const author = await signUp({ name: "Author" });
      const reader = await signUp({ name: "Reader" });
      const post = await createPostAs(author, { title: "Worth Appreciating" });

      const anonymous = await api<ApiErrorPayload>(`/api/v1/posts/${post.slug}/like`, {
        method: "POST",
      });
      expect(anonymous.status).toBe(401);

      const liked = await api<{ liked: boolean; likeCount: number }>(
        `/api/v1/posts/${post.slug}/like`,
        { method: "POST", cookie: reader.cookie },
      );
      expect(liked.status).toBe(200);
      expect(liked.body).toEqual({ liked: true, likeCount: 1 });

      const seenByReader = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`, {
        cookie: reader.cookie,
      });
      expect(seenByReader.body.post.viewer).toEqual({ liked: true, bookmarked: false });
      expect(seenByReader.body.post.stats.likes).toBe(1);

      const seenAnonymously = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`);
      expect(seenAnonymously.body.post.viewer).toEqual({ liked: false, bookmarked: false });
      expect(seenAnonymously.body.post.stats.likes).toBe(1);

      const unliked = await api<{ liked: boolean; likeCount: number }>(
        `/api/v1/posts/${post.slug}/like`,
        { method: "POST", cookie: reader.cookie },
      );
      expect(unliked.body).toEqual({ liked: false, likeCount: 0 });

      const reliked = await api<{ liked: boolean; likeCount: number }>(
        `/api/v1/posts/${post.slug}/like`,
        { method: "POST", cookie: reader.cookie },
      );
      expect(reliked.body).toEqual({ liked: true, likeCount: 1 });

      const missing = await api<ApiErrorPayload>("/api/v1/posts/does-not-exist/like", {
        method: "POST",
        cookie: reader.cookie,
      });
      expect(missing.status).toBe(404);
    });

    it("does not let anyone appreciate or bookmark unpublished stories", async () => {
      const author = await signUp();
      const other = await signUp();
      const draft = await createPostAs(author, {
        title: "Still Drafting",
        published: false,
      });

      const like = await api<ApiErrorPayload>(`/api/v1/posts/${draft.slug}/like`, {
        method: "POST",
        cookie: author.cookie,
      });
      expect(like.status).toBe(404);

      const bookmark = await api<ApiErrorPayload>(`/api/v1/posts/${draft.slug}/bookmark`, {
        method: "POST",
        cookie: other.cookie,
      });
      expect(bookmark.status).toBe(404);
    });

    it("toggles bookmarks and lists saved stories for the signed-in reader", async () => {
      const author = await signUp();
      const reader = await signUp();
      const first = await createPostAs(author, { title: "First Saved Story" });
      const second = await createPostAs(author, { title: "Second Saved Story" });

      const anonymous = await api<ApiErrorPayload>("/api/v1/users/me/bookmarks");
      expect(anonymous.status).toBe(401);

      const saveFirst = await api<{ bookmarked: boolean }>(
        `/api/v1/posts/${first.slug}/bookmark`,
        { method: "POST", cookie: reader.cookie },
      );
      expect(saveFirst.body).toEqual({ bookmarked: true });

      const saveSecond = await api<{ bookmarked: boolean }>(
        `/api/v1/posts/${second.slug}/bookmark`,
        { method: "POST", cookie: reader.cookie },
      );
      expect(saveSecond.body).toEqual({ bookmarked: true });

      const list = await api<PostListResponse>("/api/v1/users/me/bookmarks", {
        cookie: reader.cookie,
      });
      expect(list.status).toBe(200);
      expect(list.body.data.map((post) => post.slug)).toEqual([second.slug, first.slug]);
      expect(list.body.data.every((post) => post.viewer.bookmarked)).toBe(true);
      expect(list.body.meta.total).toBe(2);

      const authorList = await api<PostListResponse>("/api/v1/users/me/bookmarks", {
        cookie: author.cookie,
      });
      expect(authorList.body.data).toEqual([]);

      const remove = await api<{ bookmarked: boolean }>(
        `/api/v1/posts/${first.slug}/bookmark`,
        { method: "POST", cookie: reader.cookie },
      );
      expect(remove.body).toEqual({ bookmarked: false });

      const afterRemove = await api<PostListResponse>("/api/v1/users/me/bookmarks", {
        cookie: reader.cookie,
      });
      expect(afterRemove.body.data.map((post) => post.slug)).toEqual([second.slug]);

      const detail = await api<{ post: PostDetail }>(`/api/v1/posts/${first.slug}`, {
        cookie: reader.cookie,
      });
      expect(detail.body.post.viewer.bookmarked).toBe(false);
    });
  });

  /* ------------------------------------------------------------------------ */
  /*                            Responses (comments)                           */
  /* ------------------------------------------------------------------------ */

  describe("responses (comments)", () => {
    it("creates threaded comments and returns a nested tree", async () => {
      const author = await signUp({ name: "Story Author" });
      const reader = await signUp({ name: "First Reader" });
      const second = await signUp({ name: "Second Reader" });
      const post = await createPostAs(author, { title: "Conversation Starter" });

      const anonymous = await api<ApiErrorPayload>(`/api/v1/posts/${post.slug}/comments`, {
        method: "POST",
        body: { content: "No session" },
      });
      expect(anonymous.status).toBe(401);

      const root = await api<{ comment: CommentNode }>(`/api/v1/posts/${post.slug}/comments`, {
        method: "POST",
        cookie: reader.cookie,
        body: { content: "  Beautifully argued.  " },
      });
      expect(root.status).toBe(201);
      expect(root.body.comment).toMatchObject({
        content: "Beautifully argued.",
        parentId: null,
        replies: [],
      });
      expect(root.body.comment.author).toMatchObject({
        id: reader.user.id,
        name: "First Reader",
        username: reader.user.username,
      });

      const reply = await api<{ comment: CommentNode }>(`/api/v1/posts/${post.slug}/comments`, {
        method: "POST",
        cookie: second.cookie,
        body: { content: "Agreed — especially the second section.", parentId: root.body.comment.id },
      });
      expect(reply.status).toBe(201);
      expect(reply.body.comment.parentId).toBe(root.body.comment.id);

      const tree = await api<CommentListResponse>(`/api/v1/posts/${post.slug}/comments`);
      expect(tree.status).toBe(200);
      expect(tree.body.total).toBe(2);
      expect(tree.body.data).toHaveLength(1);
      expect(tree.body.data[0]).toMatchObject({
        id: root.body.comment.id,
        content: "Beautifully argued.",
      });
      expect(tree.body.data[0]?.replies).toHaveLength(1);
      expect(tree.body.data[0]?.replies[0]).toMatchObject({
        id: reply.body.comment.id,
        content: "Agreed — especially the second section.",
        replies: [],
      });

      const detail = await api<{ post: PostDetail }>(`/api/v1/posts/${post.slug}`);
      expect(detail.body.post.stats.comments).toBe(2);
    });

    it("validates comment content and reply targets", async () => {
      const author = await signUp();
      const reader = await signUp();
      const post = await createPostAs(author, { title: "First Story" });
      const otherPost = await createPostAs(author, { title: "Second Story" });
      const otherComment = await api<{ comment: CommentNode }>(
        `/api/v1/posts/${otherPost.slug}/comments`,
        { method: "POST", cookie: reader.cookie, body: { content: "On another story." } },
      );

      const empty = await api<ApiErrorPayload>(`/api/v1/posts/${post.slug}/comments`, {
        method: "POST",
        cookie: reader.cookie,
        body: { content: "   " },
      });
      expect(empty.status).toBe(422);
      expect(empty.body.error.code).toBe("VALIDATION_ERROR");
      expect(empty.body.error.details?.[0]?.path).toBe("content");

      const tooLong = await api<ApiErrorPayload>(`/api/v1/posts/${post.slug}/comments`, {
        method: "POST",
        cookie: reader.cookie,
        body: { content: "x".repeat(1001) },
      });
      expect(tooLong.status).toBe(422);

      const crossPost = await api<ApiErrorPayload>(`/api/v1/posts/${post.slug}/comments`, {
        method: "POST",
        cookie: reader.cookie,
        body: {
          content: "Replying across stories.",
          parentId: otherComment.body.comment.id,
        },
      });
      expect(crossPost.status).toBe(422);
      expect(crossPost.body.error.code).toBe("INVALID_PARENT");

      const unknownPost = await api<ApiErrorPayload>(
        "/api/v1/posts/no-such-story/comments",
      );
      expect(unknownPost.status).toBe(404);
    });

    it("keeps draft conversations private and blocks comments until publishing", async () => {
      const author = await signUp();
      const other = await signUp();
      const draft = await createPostAs(author, { title: "Draft Thoughts", published: false });

      const readAsOther = await api<ApiErrorPayload>(
        `/api/v1/posts/${draft.slug}/comments`,
        { cookie: other.cookie },
      );
      expect(readAsOther.status).toBe(404);

      const commentAsOther = await api<ApiErrorPayload>(
        `/api/v1/posts/${draft.slug}/comments`,
        { method: "POST", cookie: other.cookie, body: { content: "Sneaking in early." } },
      );
      expect(commentAsOther.status).toBe(404);

      const readAsAuthor = await api<CommentListResponse>(
        `/api/v1/posts/${draft.slug}/comments`,
        { cookie: author.cookie },
      );
      expect(readAsAuthor.status).toBe(200);
      expect(readAsAuthor.body.total).toBe(0);

      const commentAsAuthor = await api<ApiErrorPayload>(
        `/api/v1/posts/${draft.slug}/comments`,
        { method: "POST", cookie: author.cookie, body: { content: "Note to self." } },
      );
      expect(commentAsAuthor.status).toBe(422);
      expect(commentAsAuthor.body.error.code).toBe("STORY_NOT_PUBLISHED");
    });

    it("lets comment authors and story authors delete comments, and nobody else", async () => {
      const author = await signUp({ name: "Story Author" });
      const commenter = await signUp({ name: "Commenter" });
      const replier = await signUp({ name: "Replier" });
      const stranger = await signUp({ name: "Stranger" });
      const post = await createPostAs(author, { title: "Moderated Discussion" });

      const root = (
        await api<{ comment: CommentNode }>(`/api/v1/posts/${post.slug}/comments`, {
          method: "POST",
          cookie: commenter.cookie,
          body: { content: "Root comment" },
        })
      ).body.comment;
      const reply = (
        await api<{ comment: CommentNode }>(`/api/v1/posts/${post.slug}/comments`, {
          method: "POST",
          cookie: replier.cookie,
          body: { content: "A reply", parentId: root.id },
        })
      ).body.comment;

      const strangerDelete = await api<ApiErrorPayload>(`/api/v1/comments/${root.id}`, {
        method: "DELETE",
        cookie: stranger.cookie,
      });
      expect(strangerDelete.status).toBe(403);

      const anonymousDelete = await api<ApiErrorPayload>(`/api/v1/comments/${root.id}`, {
        method: "DELETE",
      });
      expect(anonymousDelete.status).toBe(401);

      const invalidId = await api<ApiErrorPayload>("/api/v1/comments/not-a-uuid", {
        method: "DELETE",
        cookie: stranger.cookie,
      });
      expect(invalidId.status).toBe(422);

      const missing = await api<ApiErrorPayload>(
        "/api/v1/comments/00000000-0000-4000-8000-000000000000",
        { method: "DELETE", cookie: stranger.cookie },
      );
      expect(missing.status).toBe(404);

      // The commenter deletes their own root; the reply cascades with it.
      const ownDelete = await api(`/api/v1/comments/${root.id}`, {
        method: "DELETE",
        cookie: commenter.cookie,
      });
      expect(ownDelete.status).toBe(204);
      const emptyTree = await api<CommentListResponse>(`/api/v1/posts/${post.slug}/comments`);
      expect(emptyTree.body.total).toBe(0);
      expect(emptyTree.body.data).toEqual([]);

      // The story author moderates someone else's response.
      const secondRoot = (
        await api<{ comment: CommentNode }>(`/api/v1/posts/${post.slug}/comments`, {
          method: "POST",
          cookie: replier.cookie,
          body: { content: "Second root" },
        })
      ).body.comment;
      const moderation = await api(`/api/v1/comments/${secondRoot.id}`, {
        method: "DELETE",
        cookie: author.cookie,
      });
      expect(moderation.status).toBe(204);
      const afterModeration = await api<CommentListResponse>(
        `/api/v1/posts/${post.slug}/comments`,
      );
      expect(afterModeration.body.total).toBe(0);
    });
  });

  /* ------------------------------------------------------------------------ */
  /*                    Profiles, following, settings, and stats              */
  /* ------------------------------------------------------------------------ */

  describe("profiles, settings, and writing stats", () => {
    it("updates a profile through PATCH /users/me and surfaces it publicly", async () => {
      const writer = await signUp({ name: "Alice Writer" });

      const anonymous = await api<ApiErrorPayload>("/api/v1/users/me", {
        method: "PATCH",
        body: { name: "Nope" },
      });
      expect(anonymous.status).toBe(401);

      const updated = await api<{ user: SessionUser }>("/api/v1/users/me", {
        method: "PATCH",
        cookie: writer.cookie,
        body: {
          name: "  Alice W.  ",
          username: "  Alice_Writes  ",
          bio: "  Essays on systems and craft.  ",
          avatarUrl: "https://example.com/alice.png",
        },
      });
      expect(updated.status).toBe(200);
      expect(updated.body.user).toMatchObject({
        id: writer.user.id,
        name: "Alice W.",
        username: "alice_writes",
        bio: "Essays on systems and craft.",
        avatarUrl: "https://example.com/alice.png",
      });

      const me = await api<{ user: SessionUser }>("/api/v1/auth/me", {
        cookie: writer.cookie,
      });
      expect(me.body.user.username).toBe("alice_writes");

      const profile = await api<UserProfileResponse>("/api/v1/users/alice_writes");
      expect(profile.status).toBe(200);
      expect(profile.body.user).toMatchObject({
        id: writer.user.id,
        name: "Alice W.",
        username: "alice_writes",
        bio: "Essays on systems and craft.",
        avatarUrl: "https://example.com/alice.png",
      });
      expect(profile.body.user.stats).toEqual({ posts: 0, followers: 0, following: 0 });
      expect(profile.body.user.viewer).toEqual({ isFollowing: false, isSelf: false });

      const ownProfile = await api<UserProfileResponse>("/api/v1/users/alice_writes", {
        cookie: writer.cookie,
      });
      expect(ownProfile.body.user.viewer).toEqual({ isFollowing: false, isSelf: true });

      // Clearing optional fields works with empty strings.
      const cleared = await api<{ user: SessionUser }>("/api/v1/users/me", {
        method: "PATCH",
        cookie: writer.cookie,
        body: { bio: "", avatarUrl: "" },
      });
      expect(cleared.body.user.bio).toBe("");
      expect(cleared.body.user.avatarUrl).toBeNull();
    });

    it("validates profile updates and protects usernames", async () => {
      const first = await signUp();
      const second = await signUp({ username: "claimed_name" });

      const empty = await api<ApiErrorPayload>("/api/v1/users/me", {
        method: "PATCH",
        cookie: first.cookie,
        body: {},
      });
      expect(empty.status).toBe(422);
      expect(empty.body.error.code).toBe("VALIDATION_ERROR");

      const badAvatar = await api<ApiErrorPayload>("/api/v1/users/me", {
        method: "PATCH",
        cookie: first.cookie,
        body: { avatarUrl: "javascript:alert(1)" },
      });
      expect(badAvatar.status).toBe(422);
      expect(badAvatar.body.error.details?.[0]?.path).toBe("avatarUrl");

      const badUsername = await api<ApiErrorPayload>("/api/v1/users/me", {
        method: "PATCH",
        cookie: first.cookie,
        body: { username: "Bad Name!" },
      });
      expect(badUsername.status).toBe(422);

      const longBio = await api<ApiErrorPayload>("/api/v1/users/me", {
        method: "PATCH",
        cookie: first.cookie,
        body: { bio: "b".repeat(281) },
      });
      expect(longBio.status).toBe(422);

      const taken = await api<ApiErrorPayload>("/api/v1/users/me", {
        method: "PATCH",
        cookie: first.cookie,
        body: { username: "claimed_name" },
      });
      expect(taken.status).toBe(409);
      expect(taken.body.error.code).toBe("USERNAME_TAKEN");
      expect(second.user.username).toBe("claimed_name");

      // Keeping your own username is allowed.
      const own = await api<{ user: SessionUser }>("/api/v1/users/me", {
        method: "PATCH",
        cookie: first.cookie,
        body: { username: first.user.username, name: "Renamed Writer" },
      });
      expect(own.status).toBe(200);
      expect(own.body.user.name).toBe("Renamed Writer");
    });

    it("returns 404 for unknown writers and 422 for invalid usernames", async () => {
      const missing = await api<ApiErrorPayload>("/api/v1/users/nobody_here");
      expect(missing.status).toBe(404);
      expect(missing.body.error.code).toBe("NOT_FOUND");

      const missingPosts = await api<ApiErrorPayload>("/api/v1/users/nobody_here/posts");
      expect(missingPosts.status).toBe(404);

      const invalid = await api<ApiErrorPayload>("/api/v1/users/NOT%20VALID!");
      expect(invalid.status).toBe(422);
      expect(invalid.body.error.code).toBe("VALIDATION_ERROR");
    });

    it("toggles follows, updates counts, and rejects self-follows", async () => {
      const writer = await signUp({ name: "Followed Writer" });
      const reader = await signUp({ name: "Reader" });
      const username = writer.user.username;

      const anonymous = await api<ApiErrorPayload>(`/api/v1/users/${username}/follow`, {
        method: "POST",
      });
      expect(anonymous.status).toBe(401);

      const selfFollow = await api<ApiErrorPayload>(`/api/v1/users/${username}/follow`, {
        method: "POST",
        cookie: writer.cookie,
      });
      expect(selfFollow.status).toBe(422);
      expect(selfFollow.body.error.code).toBe("CANNOT_FOLLOW_SELF");

      const missing = await api<ApiErrorPayload>("/api/v1/users/nobody_here/follow", {
        method: "POST",
        cookie: reader.cookie,
      });
      expect(missing.status).toBe(404);

      const follow = await api<{ following: boolean; followerCount: number }>(
        `/api/v1/users/${username}/follow`,
        { method: "POST", cookie: reader.cookie },
      );
      expect(follow.status).toBe(200);
      expect(follow.body).toEqual({ following: true, followerCount: 1 });

      const profileAsReader = await api<UserProfileResponse>(`/api/v1/users/${username}`, {
        cookie: reader.cookie,
      });
      expect(profileAsReader.body.user.viewer).toEqual({ isFollowing: true, isSelf: false });
      expect(profileAsReader.body.user.stats).toMatchObject({ followers: 1, following: 0 });

      const readerProfile = await api<UserProfileResponse>(
        `/api/v1/users/${reader.user.username}`,
        { cookie: reader.cookie },
      );
      expect(readerProfile.body.user.stats).toMatchObject({ followers: 0, following: 1 });
      expect(readerProfile.body.user.viewer).toEqual({ isFollowing: false, isSelf: true });

      const unfollow = await api<{ following: boolean; followerCount: number }>(
        `/api/v1/users/${username}/follow`,
        { method: "POST", cookie: reader.cookie },
      );
      expect(unfollow.body).toEqual({ following: false, followerCount: 0 });

      const profileAfter = await api<UserProfileResponse>(`/api/v1/users/${username}`, {
        cookie: reader.cookie,
      });
      expect(profileAfter.body.user.viewer.isFollowing).toBe(false);
      expect(profileAfter.body.user.stats.followers).toBe(0);
    });

    it("lists a writer's published stories with pagination while keeping drafts private", async () => {
      const writer = await signUp({ name: "Prolific Writer" });
      const first = await createPostAs(writer, { title: "First Published Story" });
      const second = await createPostAs(writer, { title: "Second Published Story" });
      const third = await createPostAs(writer, { title: "Third Published Story" });
      const draft = await createPostAs(writer, {
        title: "Private Draft Story",
        published: false,
      });

      const page1 = await api<PostListResponse>(
        `/api/v1/users/${writer.user.username}/posts?limit=2&page=1`,
      );
      expect(page1.status).toBe(200);
      expect(page1.body.data.map((post) => post.slug)).toEqual([third.slug, second.slug]);
      expect(page1.body.meta).toEqual({
        page: 1,
        limit: 2,
        total: 3,
        totalPages: 2,
        hasMore: true,
      });

      const page2 = await api<PostListResponse>(
        `/api/v1/users/${writer.user.username}/posts?limit=2&page=2`,
      );
      expect(page2.body.data.map((post) => post.slug)).toEqual([first.slug]);
      expect(page2.body.meta).toEqual({
        page: 2,
        limit: 2,
        total: 3,
        totalPages: 2,
        hasMore: false,
      });

      const asAuthor = await api<PostListResponse>(
        `/api/v1/users/${writer.user.username}/posts?limit=50`,
        { cookie: writer.cookie },
      );
      expect(asAuthor.body.data.map((post) => post.slug)).toEqual([
        third.slug,
        second.slug,
        first.slug,
      ]);
      expect(asAuthor.body.data.some((post) => post.slug === draft.slug)).toBe(false);

      const profile = await api<UserProfileResponse>(`/api/v1/users/${writer.user.username}`);
      expect(profile.body.user.stats.posts).toBe(3);
    });

    it("keeps /users/me/posts private and filters by status", async () => {
      const writer = await signUp();
      const stranger = await signUp();
      const published = await createPostAs(writer, { title: "Published One" });
      const draft = await createPostAs(writer, { title: "Draft One", published: false });
      const draft2 = await createPostAs(writer, { title: "Draft Two", published: false });

      const anonymous = await api<ApiErrorPayload>("/api/v1/users/me/posts");
      expect(anonymous.status).toBe(401);

      const asStranger = await api<PostListResponse>("/api/v1/users/me/posts", {
        cookie: stranger.cookie,
      });
      expect(asStranger.body.data).toEqual([]);

      const all = await api<PostListResponse>("/api/v1/users/me/posts?status=all", {
        cookie: writer.cookie,
      });
      expect(all.body.meta.total).toBe(3);
      expect(all.body.data.map((post) => post.slug)).toEqual([
        draft2.slug,
        draft.slug,
        published.slug,
      ]);

      const drafts = await api<PostListResponse>("/api/v1/users/me/posts?status=draft", {
        cookie: writer.cookie,
      });
      expect(drafts.body.data.map((post) => post.slug)).toEqual([draft2.slug, draft.slug]);
      expect(drafts.body.data.every((post) => !post.published)).toBe(true);

      const publishedOnly = await api<PostListResponse>(
        "/api/v1/users/me/posts?status=published",
        { cookie: writer.cookie },
      );
      expect(publishedOnly.body.data.map((post) => post.slug)).toEqual([published.slug]);

      const invalidStatus = await api<ApiErrorPayload>(
        "/api/v1/users/me/posts?status=archived",
        { cookie: writer.cookie },
      );
      expect(invalidStatus.status).toBe(422);
    });

    it("aggregates writing stats for the signed-in author", async () => {
      const writer = await signUp();
      const reader = await signUp();
      const first = await createPostAs(writer, { title: "Stats Story One" });
      await createPostAs(writer, { title: "Stats Story Two" });
      await createPostAs(writer, { title: "Stats Draft", published: false });

      // One view, one appreciation, and two responses from a reader and the author.
      await api(`/api/v1/posts/${first.slug}`, { cookie: reader.cookie });
      await api(`/api/v1/posts/${first.slug}/like`, {
        method: "POST",
        cookie: reader.cookie,
      });
      await api(`/api/v1/posts/${first.slug}/comments`, {
        method: "POST",
        cookie: reader.cookie,
        body: { content: "A response for the stats." },
      });
      const reply = await api<{ comment: CommentNode }>(
        `/api/v1/posts/${first.slug}/comments`,
        { method: "POST", cookie: writer.cookie, body: { content: "The author replying." } },
      );
      expect(reply.status).toBe(201);

      const anonymous = await api<ApiErrorPayload>("/api/v1/users/me/stats");
      expect(anonymous.status).toBe(401);

      const res = await api<UserStatsResponse>("/api/v1/users/me/stats", {
        cookie: writer.cookie,
      });
      expect(res.status).toBe(200);
      expect(res.body.stats).toEqual({
        totalPosts: 3,
        publishedPosts: 2,
        drafts: 1,
        totalViews: 1,
        totalLikes: 1,
        totalComments: 2,
      });

      const emptyWriter = await signUp();
      const empty = await api<UserStatsResponse>("/api/v1/users/me/stats", {
        cookie: emptyWriter.cookie,
      });
      expect(empty.body.stats).toEqual({
        totalPosts: 0,
        publishedPosts: 0,
        drafts: 0,
        totalViews: 0,
        totalLikes: 0,
        totalComments: 0,
      });
    });
  });

  /* ------------------------------------------------------------------------ */
  /*                               Trending tags                              */
  /* ------------------------------------------------------------------------ */

  describe("trending tags", () => {
    it("counts only published stories and ranks by usage", async () => {
      const alice = await signUp();
      const bob = await signUp();
      await createPostAs(alice, { title: "Tagged Story One", tags: ["Design", "Craft"] });
      const second = await createPostAs(alice, { title: "Tagged Story Two", tags: ["Design"] });
      await createPostAs(bob, {
        title: "Tagged Draft",
        tags: ["Design", "Secret"],
        published: false,
      });

      const res = await api<{ data: TrendingTag[] }>("/api/v1/tags/trending");
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([
        { name: "Design", slug: "design", count: 2 },
        { name: "Craft", slug: "craft", count: 1 },
      ]);

      const limited = await api<{ data: TrendingTag[] }>("/api/v1/tags/trending?limit=1");
      expect(limited.body.data).toEqual([{ name: "Design", slug: "design", count: 2 }]);

      // Unpublishing a story immediately removes it from the counts.
      await api(`/api/v1/posts/${second.slug}`, {
        method: "PUT",
        cookie: alice.cookie,
        body: { published: false },
      });
      const afterUnpublish = await api<{ data: TrendingTag[] }>("/api/v1/tags/trending");
      expect(afterUnpublish.body.data).toEqual([
        { name: "Craft", slug: "craft", count: 1 },
        { name: "Design", slug: "design", count: 1 },
      ]);

      const invalidLimit = await api<ApiErrorPayload>("/api/v1/tags/trending?limit=999");
      expect(invalidLimit.status).toBe(422);
    });
  });
});
