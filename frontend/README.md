# Inkwell — Web Client

React single-page application for [Inkwell](../README.md): editorial feeds, the article reader, the Markdown editor with autosave, writer dashboard, bookmarks, notifications, settings & security, and the `⌘K` command palette for ranked full-text search.

> Product overview and full-stack setup live in the root [`README.md`](../README.md). System design: [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md).

## Stack

- **React 19** + **TypeScript** (strict, `verbatimModuleSyntax`) + **Vite 7**
- **Routing:** React Router 7 (`react-router-dom`)
- **Server state:** TanStack Query 5 (`useInfiniteQuery`, precise invalidation, `keepPreviousData` on feed tab/filter changes)
- **Styling:** Tailwind CSS v4 via `@tailwindcss/vite`, self-hosted variable fonts (Inter, Newsreader, JetBrains Mono via Fontsource)
- **Content:** `react-markdown` + `remark-gfm` + `rehype-highlight` (no raw HTML), `highlight.js` styles
- **Icons & toasts:** `lucide-react`, `sonner`
- **Contracts:** DTO types and validation rules from `@inkwell/common`
- **Testing:** Vitest + Testing Library + `user-event` + jsdom

## Getting started

The SPA expects the API on the same origin (`/api/v1` by default). In production on Vercel the root project serves `frontend/dist` and rewrites `/api/*`, `/uploads/*`, and feeds to the Express serverless function on the same origin. In development Vite proxies `/api` and `/uploads` to `http://localhost:8787`, so cookies stay first-party.

```bash
# from the repository root
npm install
npm run build -w common       # shared contracts must be built first

# start API (8787), worker, and Vite dev server (5173) together
npm run dev
# …or only the web client:
npm run dev -w frontend
```

Open <http://localhost:5173>. With seeded data, sign in as `maya@inkwell.dev` / `password123` (see root README → Demo accounts).

### Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | empty | Base URL for the API **including** `/api/v1` when the API is on a different origin (e.g. `https://api.example.com/api/v1`). Empty means same-origin `/api/v1`. Copy `frontend/.env.example` → `frontend/.env` to override. |
| `VITE_DEV_PROXY_TARGET` | `http://localhost:8787` | Where the Vite dev server proxies `/api` and `/uploads` |

When `VITE_API_URL` points at another origin the API must list the web origin in `CORS_ORIGIN`, and the session cookie needs `COOKIE_SAMESITE=None` + `COOKIE_SECURE=true` over HTTPS. Same-origin deployment (Vite proxy locally, nginx in Docker, the single Vercel project) avoids that configuration entirely; leave `VITE_API_URL` empty or unset on Vercel.

## Scripts

| Command (in `frontend/`) | What it does |
| --- | --- |
| `npm run dev` | Vite dev server on port 5173 |
| `npm run build` | `tsc -b && vite build` → `dist/` |
| `npm run preview` | Serve the production build on port 4173 |
| `npm run typecheck` | `tsc -b --noEmit` |
| `npm run lint` | ESLint 9 (flat config) |
| `npm test` | Vitest run (59 tests across 12 files) |
| `npm run test:watch` | Vitest in watch mode |

## Source layout

```text
frontend/src/
├── main.tsx                     # React root: QueryClientProvider, AuthProvider, BrowserRouter, Toaster
├── App.tsx                      # Routes, ErrorBoundary, AppShell, RequireAuth/GuestOnly
├── pages/
│   ├── HomePage.tsx             # Latest / Trending / Following feeds, tag filter, search filter, load-more
│   ├── ArticlePage.tsx          # Story reader: cover, Markdown, likes, bookmarks, comments
│   ├── WritePage.tsx            # Editor + Markdown preview, autosave, local drafts, cover upload
│   ├── DashboardPage.tsx        # Writer's stories, drafts, and stats
│   ├── BookmarksPage.tsx        # Paginated saved stories
│   ├── NotificationsPage.tsx    # Inbox with unread filter, pagination, mark read / read-all
│   ├── ProfilePage.tsx          # Writer profile, follow button, stories
│   ├── SettingsPage.tsx         # Profile (incl. avatar upload) + SecuritySettings
│   ├── AuthPage.tsx             # Sign in / sign up
│   └── NotFoundPage.tsx
├── components/
│   ├── AppShell.tsx / Navbar.tsx        # Landmarks, skip link, nav, palette trigger, bell, user menu
│   ├── CommandPalette.tsx               # ⌘K / Ctrl+K dialog: quick links + debounced /search results
│   ├── NotificationBell.tsx             # Unread badge + recent notifications dropdown
│   ├── NotificationRow.tsx              # Shared row for bell dropdown and inbox page
│   ├── SecuritySettings.tsx             # Change password, active sessions, revoke, sign out others
│   ├── ErrorBoundary.tsx                # Catches render errors with reload / recovery actions
│   ├── SnippetText.tsx                  # Renders «…» search snippets as safe React nodes
│   ├── Markdown.tsx, PostCard.tsx, CommentSection.tsx, FollowButton.tsx, CoverImage.tsx …
│   └── ui/                              # Button styles, avatar, …
├── context/
│   ├── AuthContext.tsx                  # Bootstraps /auth/me, exposes user/signIn/signOut
│   └── auth-context.ts                  # Context + hook (kept separate for fast-refresh linting)
├── hooks/                               # useDebouncedValue, usePageTitle
├── lib/
│   ├── api.ts                           # Typed fetch wrapper: credentials include, ApiError with code/details
│   ├── queries.ts                       # TanStack Query hooks + query keys + mutations
│   ├── drafts.ts                        # localStorage backup for new stories
│   ├── uploads.ts                       # Client-side type/size checks + multipart upload helper
│   ├── notifications.ts                 # Unread count polling + notification labels
│   ├── sessions.ts                      # Device/OS labels parsed from user-agent strings
│   ├── snippet.ts                       # «…» marker parsing for SnippetText
│   ├── navigation.ts, format.ts
└── test/
    ├── setup.ts                         # jest-dom matchers, cleanup, storage reset between tests
    ├── fixtures.ts                      # Sample DTOs (users, posts, notifications, sessions…)
    └── apiMock.ts                       # `api` mock + reset helper for component tests
```

## Notable behaviour

### Command palette (`⌘K` / `Ctrl+K`)

`CommandPalette` opens from anywhere with `⌘K` / `Ctrl+K` (or the navbar search button), focuses its input, traps Tab focus, and closes on `Esc`. Quick links appear when the query is empty; typing debounces (`useDebouncedValue`) and calls `GET /api/v1/search?q=…&type=all`, rendering grouped Stories / Writers / Tags results. Story hits show `ts_headline` snippets with `«…»` markers through `SnippetText` (highlights are rendered as `<mark>` React nodes, never HTML). Arrow keys move the active option, Enter navigates, and stale requests are aborted.

### Notifications

`NotificationBell` polls `GET /notifications/unread-count` (paused when signed out), shows a small preview list with per-item mark-read, and links to `/notifications`. The inbox page supports an “Unread only” filter, load-more pagination, per-item read, and “Mark all as read”; mutations invalidate `notifications` and `notificationsUnread` keys. `NotificationRow` maps each type (`LIKE`, `COMMENT`, `REPLY`, `FOLLOW`, `NEW_POST`) to an icon, actor, action phrase, and target link.

### Settings & security

`SecuritySettings` contains:

- **Change password** — current password, new password, confirmation, with client-side validation mirroring the shared schema (≥ 8 chars, ≤ 72, different from current). On success it reports how many other sessions were revoked and signs out the other devices.
- **Active sessions** — `GET /auth/sessions` listed with device/OS labels parsed from the user agent (`lib/sessions.ts`), IP, last-seen time, and a “This device” badge; each row has a revoke action guarded by `ConfirmDialog` (revoking the current session signs you out).
- **Sign out everywhere else** — `POST /auth/sessions/revoke-others` with confirmation and a toast reporting how many sessions were revoked.

Profile settings on the same page include avatar upload via the validated `/api/v1/uploads/image` endpoint.

### Write page: autosave and local draft recovery

- **Existing stories** autosave 1.8 s after the last edit (`PUT /posts/:slug`). Autosave writes are serialized (`saving` / `autosaving` / `editVersionRef`), so a manual Save awaits any in-flight autosave before writing and never overwrites newer text with an older response. Failures surface an “Autosave paused” indicator with a retry path, and background autosave errors do not pop a toast storm.
- **New stories** have no slug yet, so the draft is backed up to `localStorage` (`inkwell:draft:new`) 700 ms after typing (title, content, tags, cover, excerpt). Returning to Write with a saved backup shows a Restore / Discard banner. Successful Save or Publish clears the backup.
- Cover images upload through `lib/uploads.ts`, which validates type and size client-side (2 MB; PNG, JPEG, WebP, GIF) before posting multipart `FormData` and surfacing server error codes.

### Resilience & accessibility

- `ErrorBoundary` wraps the route tree and offers reload / home recovery instead of a blank screen.
- A skip link jumps to `#main-content`; the shell uses semantic landmarks (`header`, `nav`, `main`), visible focus rings, labelled icon buttons, `aria-live` regions for async status, and keyboard-operable dialogs.
- Route guards (`RequireAuth`, `GuestOnly`) redirect after auth state resolves; the API client clears cached queries on sign-out or revocation.

## Testing

```bash
npm test              # from frontend/, or `npm test -w frontend` from the root
npm run test:watch
```

Tests use Vitest with jsdom (`vite.config.ts` → `test.environment`), `@testing-library/react`, `@testing-library/user-event`, and `jest-dom` matchers. Component tests mock the API module with the shared pattern:

```ts
vi.mock("../lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/api")>()),
  api: vi.fn(),
}));
// then use apiMock / resetApiMock from src/test/apiMock.ts
```

Coverage (12 files, 62 tests):

- `lib/` — `api.test.ts` (including non-JSON 2xx handling), `snippet.test.ts`, `drafts.test.ts`, `uploads.test.ts`, `sessions.test.ts`, `notifications.test.ts`
- `components/` — `CommandPalette.test.tsx`, `NotificationBell.test.tsx`, `SecuritySettings.test.tsx`, `SnippetText.test.tsx`, `ErrorBoundary.test.tsx`
- `pages/` — `WritePage.test.tsx` (existing-story autosave, manual save serialization, new-story local backup + restore/discard)

## Linting, formatting, and build

- ESLint 9 flat config (`eslint.config.js`): `@eslint/js` recommended, `typescript-eslint` recommended, `react-hooks`, `react-refresh` (context and hook are split across files to satisfy fast-refresh rules).
- `npm run build` runs `tsc -b` first, then `vite build` to `dist/`. The bundle is split into long-lived chunks via `build.rollupOptions.output.manualChunks` (`react`, `markdown` for react-markdown/remark/rehype/highlight.js, `query`, `ui`, `vendor`), keeping every chunk under Vite's 500 kB advisory, so app deploys don't invalidate cached vendor code.
- `npm run preview` serves the production build on port 4173 with the same `/api` and `/uploads` proxy as the dev server (override the target with `VITE_DEV_PROXY_TARGET`).

## Deployment (Vercel or Docker)

On Vercel the **repository root** is the recommended project root: root `vercel.json` runs `npm run build:vercel`, publishes the Vite SPA, rewrites API/uploads/feed paths to the Express function, and falls back to `/index.html` for SPA routes. A Vercel project whose Root Directory is `frontend/` also works through `frontend/vercel.json` and the `build:vercel` script in `frontend/package.json`, which delegate to the repository root and stage the same function payload. Import the production environment from root `.env.vercel` (see [`.env.vercel.example`](../.env.vercel.example)) with `VITE_API_URL` empty/unset so the build uses same-origin `/api/v1`; the legacy `https://your-api-host.example.com/api/v1` placeholder is ignored at runtime even if it remains in the environment.

For self-hosting, `Dockerfile` builds the SPA in a Node 22 stage and serves it from `nginx:1.27-alpine`. [`nginx.conf`](nginx.conf):

- serves hashed assets from `/assets/` with `Cache-Control: public, max-age=31536000, immutable`, and `index.html` with `no-cache`;
- proxies `/api/` (with `client_max_body_size 3m` for uploads), `/uploads/`, `/feed.xml`, `/sitemap.xml`, and `/robots.txt` to the `api` service on port 8787, so the browser talks to a single origin (uploaded images themselves are stored in Postgres, not on disk);
- falls back to `/index.html` for client-side routes, enables gzip, and hides server tokens.

Build from the repository root: `docker build -f frontend/Dockerfile -t inkwell-web .` (or simply `docker compose up --build`).

## Further reading

- [Root README](../README.md) — product tour, architecture diagram, API overview, trade-offs
- [Architecture](../docs/ARCHITECTURE.md) — full system design, including the frontend architecture section
- [ADRs](../docs/adr/) — search, sessions, jobs, shared contracts, uploads
- [Contributing](../CONTRIBUTING.md) · [Security policy](../SECURITY.md)
