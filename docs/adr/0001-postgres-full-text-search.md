# ADR 0001 — PostgreSQL full-text search for stories, writers, and tags

- **Status:** Accepted
- **Date:** 2026-12-25
- **Deciders:** Inkwell maintainers
- **Related:** [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md#full-text-search), `backend/src/lib/search.ts`, `backend/src/services/searchService.ts`, migrations `20261226000000_flagship_platform` and `20261226000001_schema_safe_fts`

## Context

Inkwell needs search in two places: a ranked, highlighted story search (home feed filter and the `⌘K` command palette) and lightweight lookups for writers and tags. Results must respect the same visibility rules as the rest of the product — drafts never leak to other readers, feed filters (`author`, `tag`, `following`) compose with the query, and the view model is the same serializer the normal feeds use.

Constraints that shaped the decision:

- **One database.** The whole product runs on a single PostgreSQL instance (Neon in development, Postgres 16 in CI and Docker). There is no search cluster, no message bus, and no background sync budget to operate.
- **Read-consistency matters more than index sophistication.** A story that was published a second ago must be findable immediately; an unpublished or edited story must stop matching stale text immediately.
- **Small data, sharp UX.** Titles, excerpts, tags, author names, and Markdown bodies are indexed. Snippets should show the matched words in context, highlighted, so the palette feels instant and precise.
- **Untrusted input.** The query string comes straight from a keyboard; it must never be able to inject `tsquery` operators or alter ranking semantics.

## Decision

Use PostgreSQL's built-in full-text search with a **trigger-maintained, weighted `tsvector` column** on `Post` and a GIN index.

### Indexing

- `Post.searchVector tsvector` is computed from `to_tsvector('english', …)` in four weight classes:
  - **A** — title
  - **B** — excerpt, tag names, author name, author username
  - **C** — Markdown body
- A GIN index (`Post_searchVector_idx`) backs `@@` lookups. It is declared in raw SQL because Prisma Migrate does not express GIN indexes on `Unsupported("tsvector")` columns.
- The vector is recomputed by `BEFORE INSERT OR UPDATE` triggers (`posts_search_vector`) and refreshed when related rows change:
  - `post_tags_search_vector` on `_PostToTag` (insert/delete) re-indexes the affected post.
  - `users_search_vector` on `User` (name/username update) re-indexes that author's posts.
  - `tags_search_vector` on `Tag` (rename) re-indexes posts carrying the tag.
- Trigger functions guard against recursion with `pg_trigger_depth() = 0` and build dynamic SQL with `TG_TABLE_SCHEMA` (`%I`). This keeps the same migrations correct in `public` and in the non-public `inkwell_test` schema (see “Schema-safe raw SQL” in the architecture doc).

### Querying

- `buildPrefixTsQuery(raw)` lowercases, strips diacritics, keeps only Unicode letters and digits, truncates each token to 48 characters, deduplicates, caps at 12 tokens, and emits `token:* & token:* …`. No user character can reach `to_tsquery` as an operator, and prefix matching gives search-as-you-type behaviour (`desig` → *Designing*).
- Ranking uses `ts_rank(searchVector, query, 32)` (normalised so rank lies in `(0, 1)`) with `publishedAt DESC NULLS LAST, id ASC` as deterministic tie-breakers.
- Snippets come from `ts_headline('english', content, query, 'StartSel=«,StopSel=»,MaxWords=30,MinWords=12,MaxFragment=1,…')`. The `«»` markers are rendered as React nodes by `SnippetText` — never as raw HTML.
- `GET /api/v1/search?q=&type=all|posts|people|tags&limit=` fans out posts, people, and tags in parallel and returns one payload. People search requires every token to match name or username; tag search matches slug/name and returns only tags that have at least one published story; posts always filter `published = true`.
- `GET /api/v1/posts?q=` reuses `searchPostIds` to get ranked ids and snippets (composed with `tab`, `tag`, `author`, and pagination), then hydrates the rows through the normal feed serializer.

## Alternatives considered

| Option | Why not |
| --- | --- |
| `ILIKE '%term%'` on title/content | No ranking, no stemming, no snippets, sequential scans, and leading-wildcard queries scale terribly. |
| Application-computed `tsvector` written on save | Misses side-channel changes (tag rename, author rename, tag attach/detach) unless every write path remembers to recompute; triggers make it impossible to forget. |
| Materialized view / periodic reindex | Results go stale, and refreshes compete with live traffic. |
| External engine (OpenSearch, Meilisearch, Algolia) | Adds a second stateful system, credentials, sync pipeline, and consistency lag for a dataset that fits comfortably in Postgres. Revisit if corpus or query sophistication outgrow it. |
| `pg_trgm` only | Good for fuzzy substring matching, weak for ranked multi-word relevance and highlighted context. Planned as a complement, not a replacement. |

## Consequences

**Positive**

- Search is transactionally consistent with stories, tags, and authors — no sync lag, no dual writes.
- Zero extra infrastructure, credentials, or cost; the GIN index travels with migrations and works in every environment including tests.
- Stemming and stop-word handling come from the `english` text-search configuration for free.
- Filters and visibility are ordinary SQL predicates over the same tables, so draft privacy is enforced in one place.
- Search input is structurally incapable of `tsquery` injection.

**Negative / trade-offs**

- **Lexical only.** No typo tolerance, synonyms, or semantic recall; a misspelling simply misses. `pg_trgm` (similarity fallback) is the planned bridge.
- Ranking is PostgreSQL's `ts_rank`, not BM25 — good enough for this corpus, not tunable like a dedicated engine.
- The `english` configuration only — no stemming for other languages until a per-post language column is added.
- Triggers add write amplification: every post or tag write re-tokenises the affected documents synchronously.
- Queries made only of stop words produce an empty `tsquery`; the service treats that as “no searchable tokens” and returns an empty result rather than an error.
- Raw SQL bypasses Prisma's `?schema=` qualification, so every table reference must go through `tableRef(prisma, "Model")`; the integration suite runs in `inkwell_test` specifically to catch omissions.

## Follow-ups

- Add `pg_trgm` similarity fallback for zero-result queries and “did you mean” suggestions.
- Generate `searchVector` as a stored generated column if/when tag and author denormalisation moves into `Post` (simplifies triggers).
- Introduce a `language` column and per-language configurations for multilingual publishing.
- If the corpus or relevance requirements outgrow Postgres, move to a dedicated engine while keeping `searchPostIds` as the seam.
