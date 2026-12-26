import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  PenLine,
  SearchX,
  TrendingUp,
  Users,
} from "lucide-react";
import type { PostSummary } from "@inkwell/common";
import { useAuth } from "../context/auth-context";
import { errorMessage } from "../lib/api";
import { readingTimeLabel } from "../lib/format";
import { useFeed, useTrendingTags } from "../lib/queries";
import { usePageTitle } from "../hooks/usePageTitle";
import { PostCard, PostCardSkeleton } from "../components/PostCard";
import { CoverImage } from "../components/CoverImage";
import { Avatar } from "../components/ui/Avatar";
import { buttonClass } from "../components/ui/buttonStyles";
import { EmptyState, ErrorState } from "../components/FeedStates";

type FeedTab = "latest" | "trending" | "following";

const tabCopy: Record<FeedTab, { eyebrow: string; heading: string; description: string }> = {
  latest: {
    eyebrow: "Fresh off the desk",
    heading: "Latest stories",
    description: "New essays from the Inkwell community, ordered by the moment they were published.",
  },
  trending: {
    eyebrow: "Most appreciated",
    heading: "Trending this week",
    description: "The stories readers are returning to, saving, and passing along.",
  },
  following: {
    eyebrow: "Your network",
    heading: "From writers you follow",
    description: "A quieter feed with only the people you chose to keep close.",
  },
};

const tabs: Array<{ id: FeedTab; label: string; href: string }> = [
  { id: "latest", label: "Latest", href: "/" },
  { id: "trending", label: "Trending", href: "/?tab=trending" },
  { id: "following", label: "Following", href: "/?tab=following" },
];

function FeaturedCard({ post }: { post: PostSummary }) {
  return (
    <Link to={`/blog/${post.slug}`} className="group relative block">
      <div className="absolute -left-3 -top-3 z-10 hidden rounded-full bg-ink px-4 py-2 text-[10px] font-bold uppercase tracking-[0.18em] text-paper shadow-card sm:block">
        Editor&apos;s pick
      </div>
      <article className="overflow-hidden rounded-[28px] border border-line bg-paper-light p-3 shadow-card transition-all duration-500 group-hover:-translate-y-1.5 group-hover:shadow-float">
        <CoverImage
          src={post.coverImage}
          seed={post.title}
          alt=""
          priority
          className="aspect-[16/10] w-full rounded-[20px]"
        />
        <div className="px-3 pb-4 pt-5 sm:px-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold uppercase tracking-[0.14em] text-accent-dark">
            {post.tags.slice(0, 2).map((tag) => (
              <span key={tag.slug}>{tag.name}</span>
            ))}
          </div>
          <h2 className="mt-3 font-serif text-[28px] font-semibold leading-[1.1] tracking-[-0.025em] text-ink transition-colors group-hover:text-accent-dark sm:text-[32px]">
            {post.title}
          </h2>
          <p className="mt-3 line-clamp-2 text-[15px] leading-relaxed text-ink-soft">
            {post.excerpt}
          </p>
          <div className="mt-5 flex items-center justify-between border-t border-line pt-4">
            <div className="flex items-center gap-2.5">
              <Avatar name={post.author.name} src={post.author.avatarUrl} size="sm" />
              <div>
                <p className="text-[13px] font-semibold text-ink">{post.author.name}</p>
                <p className="text-xs text-ink-muted">{readingTimeLabel(post.readingTime)}</p>
              </div>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-line text-ink transition-all duration-300 group-hover:border-ink group-hover:bg-ink group-hover:text-paper">
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
        </div>
      </article>
    </Link>
  );
}

function FeaturedSkeleton() {
  return (
    <div className="rounded-[28px] border border-line bg-paper-light p-3 shadow-card">
      <div className="skeleton aspect-[16/10] w-full rounded-[20px]" />
      <div className="px-6 pb-6 pt-7">
        <div className="skeleton h-3 w-32 rounded-full" />
        <div className="skeleton mt-4 h-8 w-11/12 rounded-lg" />
        <div className="skeleton mt-2 h-8 w-2/3 rounded-lg" />
        <div className="skeleton mt-4 h-4 w-full rounded-md" />
        <div className="mt-6 flex items-center gap-3 border-t border-line pt-5">
          <div className="skeleton h-8 w-8 rounded-full" />
          <div className="skeleton h-4 w-28 rounded-full" />
        </div>
      </div>
    </div>
  );
}

function Sidebar({
  activeTag,
  picks,
  picksLoading,
}: {
  activeTag?: string;
  picks: PostSummary[];
  picksLoading: boolean;
}) {
  const { user } = useAuth();
  const tagsQuery = useTrendingTags(10);

  return (
    <aside className="space-y-8 lg:sticky lg:top-24 lg:self-start">
      <section className="rounded-3xl border border-line bg-paper-light p-6">
        <div className="flex items-center justify-between">
          <h2 className="font-serif text-2xl font-semibold tracking-[-0.02em] text-ink">
            Trending topics
          </h2>
          <TrendingUp className="h-4 w-4 text-accent" aria-hidden="true" />
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          {tagsQuery.isPending
            ? Array.from({ length: 8 }).map((_, index) => (
                <div
                  key={index}
                  className="skeleton h-8 rounded-full"
                  style={{ width: `${62 + ((index * 19) % 48)}px` }}
                />
              ))
            : null}
          {tagsQuery.data?.map((tag) => {
            const active = tag.slug === activeTag;
            return (
              <Link
                key={tag.slug}
                to={active ? "/" : `/?tag=${tag.slug}`}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors ${
                  active
                    ? "border-ink bg-ink text-paper"
                    : "border-line bg-paper text-ink-soft hover:border-ink/35 hover:text-ink"
                }`}
              >
                {tag.name}
                <span className={`text-[11px] ${active ? "text-paper/60" : "text-ink-muted"}`}>
                  {tag.count}
                </span>
              </Link>
            );
          })}
        </div>
        {tagsQuery.isError ? (
          <p className="mt-3 text-xs text-ink-muted">Topics are taking a moment to load.</p>
        ) : null}
      </section>

      <section className="border-t border-line pt-7">
        <div className="flex items-baseline justify-between">
          <h2 className="font-serif text-2xl font-semibold tracking-[-0.02em] text-ink">
            Community picks
          </h2>
          <Link
            to="/?tab=trending"
            className="text-xs font-semibold text-accent-dark transition-colors hover:text-accent"
          >
            See all
          </Link>
        </div>
        <div className="mt-5 space-y-5">
          {picksLoading
            ? Array.from({ length: 3 }).map((_, index) => (
                <div key={index} className="flex gap-4">
                  <div className="skeleton h-7 w-7 shrink-0 rounded-full" />
                  <div className="flex-1">
                    <div className="skeleton h-4 w-full rounded-md" />
                    <div className="skeleton mt-2 h-4 w-2/3 rounded-md" />
                    <div className="skeleton mt-3 h-3 w-24 rounded-full" />
                  </div>
                </div>
              ))
            : picks.slice(0, 3).map((post, index) => (
                <Link key={post.id} to={`/blog/${post.slug}`} className="group flex gap-4">
                  <span className="font-serif text-2xl font-medium italic leading-none text-accent/70">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <div className="min-w-0">
                    <h3 className="font-serif text-[19px] font-semibold leading-[1.22] tracking-[-0.015em] text-ink transition-colors group-hover:text-accent-dark">
                      {post.title}
                    </h3>
                    <p className="mt-1.5 text-xs text-ink-muted">
                      {post.author.name} · {readingTimeLabel(post.readingTime)}
                    </p>
                  </div>
                </Link>
              ))}
          {!picksLoading && picks.length === 0 ? (
            <p className="text-sm text-ink-muted">Nothing here yet — be the first to publish.</p>
          ) : null}
        </div>
      </section>

      <section className="relative overflow-hidden rounded-3xl bg-ink p-6 text-paper">
        <div
          className="pointer-events-none absolute -right-10 -top-12 h-36 w-36 rounded-full border border-paper/10"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -right-4 -top-6 h-24 w-24 rounded-full bg-accent/25 blur-2xl"
          aria-hidden="true"
        />
        <span className="eyebrow text-accent">Your turn</span>
        <h2 className="mt-3 font-serif text-[26px] font-medium leading-[1.15] tracking-[-0.02em]">
          {user ? "What are you working on?" : "Have something worth saying?"}
        </h2>
        <p className="mt-2.5 text-sm leading-relaxed text-paper/60">
          {user
            ? "Turn a half-formed thought into a story. The blank page is friendlier with a good editor."
            : "Create an account, draft in Markdown, and publish when it feels right. Your first reader is waiting."}
        </p>
        <Link
          to={user ? "/write" : "/signup"}
          className="mt-5 inline-flex h-10 items-center gap-2 rounded-full bg-paper px-4 text-[13px] font-semibold text-ink transition-colors hover:bg-white"
        >
          <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
          {user ? "Start a story" : "Become a writer"}
        </Link>
      </section>
    </aside>
  );
}

export function HomePage() {
  const { user, isLoading: authLoading } = useAuth();
  const [params] = useSearchParams();
  const q = params.get("q")?.trim() || undefined;
  const tag = params.get("tag")?.trim() || undefined;
  const tabParam = params.get("tab");
  const tab: FeedTab =
    tabParam === "trending" || tabParam === "following" ? tabParam : "latest";

  const isFiltered = Boolean(q || tag);
  const followingNeedsAuth = tab === "following" && !authLoading && !user;

  const feed = useFeed({ tab, q, tag }, !followingNeedsAuth);
  const trendingPreview = useFeed({ tab: "trending", limit: 5 });

  const posts = feed.data?.pages.flatMap((page) => page.data) ?? [];
  const total = feed.data?.pages[0]?.meta.total ?? 0;
  const picks = trendingPreview.data?.pages[0]?.data ?? [];
  const featured = picks[0];
  const heroAuthors = Array.from(
    new Map(picks.slice(0, 5).map((post) => [post.author.id, post.author])).values(),
  ).slice(0, 4);

  usePageTitle(
    q
      ? `Search: ${q}`
      : tag
        ? `#${tag}`
        : tab === "trending"
          ? "Trending"
          : tab === "following"
            ? "Following"
            : undefined,
  );

  const copy = tabCopy[tab];

  let feedHeading = copy.heading;
  let feedEyebrow = copy.eyebrow;
  let feedDescription = copy.description;
  if (q) {
    feedEyebrow = "Search";
    feedHeading = `Results for “${q}”`;
    feedDescription = "Stories, writers, and topics that match your search.";
  } else if (tag) {
    feedEyebrow = "Topic";
    feedHeading = `#${tag}`;
    feedDescription = "Every published story filed under this topic.";
  }

  return (
    <>
      {!isFiltered && tab === "latest" ? (
        <section className="paper-grain relative overflow-hidden border-b border-line">
          <div
            className="pointer-events-none absolute -right-40 -top-32 h-[460px] w-[460px] rounded-full bg-accent/10 blur-3xl"
            aria-hidden="true"
          />
          <div className="container-ink grid gap-12 py-14 lg:grid-cols-[1.06fr_0.94fr] lg:items-center lg:gap-16 lg:py-20">
            <div className="rise">
              <div className="flex items-center gap-3">
                <span className="h-px w-9 bg-accent" aria-hidden="true" />
                <span className="eyebrow text-accent-dark">The Inkwell Journal · Issue 01</span>
              </div>
              <h1 className="mt-6 font-serif text-[50px] font-medium leading-[0.95] tracking-[-0.045em] text-ink sm:text-[64px] lg:text-[76px]">
                Ideas worth <span className="font-medium italic text-accent">sitting</span> with.
              </h1>
              <p className="mt-6 max-w-xl text-[17px] leading-[1.7] text-ink-soft">
                A quiet corner of the internet for essays on software, design, product, and the
                craft of building things — written by people who care about the details.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <a href="#stories" className={buttonClass("primary", "lg")}>
                  Start reading
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                </a>
                <Link to={user ? "/write" : "/signup"} className={buttonClass("secondary", "lg")}>
                  <PenLine className="h-4 w-4" aria-hidden="true" />
                  {user ? "Write a story" : "Become a writer"}
                </Link>
              </div>
              <div className="mt-9 flex flex-wrap items-center gap-3 text-[13px] text-ink-muted">
                {heroAuthors.length > 0 ? (
                  <span className="flex -space-x-2">
                    {heroAuthors.map((author) => (
                      <Avatar
                        key={author.id}
                        name={author.name}
                        src={author.avatarUrl}
                        size="sm"
                        className="ring-2 ring-paper"
                      />
                    ))}
                  </span>
                ) : null}
                <span>Essays from engineers, designers, and founders.</span>
              </div>
            </div>

            <div className="rise rise-2">
              {featured ? (
                <FeaturedCard post={featured} />
              ) : trendingPreview.isError ? (
                <div className="rounded-[28px] border border-line bg-paper-light p-8 shadow-card">
                  <span className="eyebrow text-accent-dark">A note from the editor</span>
                  <p className="mt-4 font-serif text-3xl font-medium leading-[1.2] tracking-[-0.02em] text-ink">
                    The best essays don&apos;t shout. They make you stop, think, and reach for a
                    pen.
                  </p>
                  <Link
                    to="/?tab=trending"
                    className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-accent-dark hover:text-accent"
                  >
                    Browse trending stories
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              ) : (
                <FeaturedSkeleton />
              )}
            </div>
          </div>
        </section>
      ) : null}

      <section id="stories" className="container-ink scroll-mt-24 py-12 lg:py-16">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-16 xl:gap-20">
          <div className="min-w-0">
            <div className="border-b border-line pb-7">
              <div className="flex flex-wrap items-end justify-between gap-5">
                <div>
                  <span className="eyebrow text-accent-dark">{feedEyebrow}</span>
                  <h2 className="mt-2 font-serif text-4xl font-medium tracking-[-0.03em] text-ink sm:text-[44px]">
                    {feedHeading}
                  </h2>
                  <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-muted">
                    {feedDescription}
                  </p>
                </div>
                {!isFiltered ? (
                  <div className="inline-flex w-fit rounded-full border border-line bg-paper-light p-1">
                    {tabs.map((item) => {
                      const active = tab === item.id;
                      return (
                        <Link
                          key={item.id}
                          to={item.href}
                          className={`rounded-full px-4 py-2 text-[13px] font-semibold transition-colors ${
                            active
                              ? "bg-ink text-paper"
                              : "text-ink-soft hover:bg-paper-deep hover:text-ink"
                          }`}
                        >
                          {item.label}
                        </Link>
                      );
                    })}
                  </div>
                ) : (
                  <Link
                    to="/"
                    className="inline-flex items-center gap-1.5 rounded-full border border-line bg-paper-light px-4 py-2 text-[13px] font-semibold text-ink-soft transition-colors hover:border-ink/35 hover:text-ink"
                  >
                    Clear filter
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                )}
              </div>
              {!feed.isError && feed.data ? (
                <p className="mt-4 text-xs font-medium uppercase tracking-[0.14em] text-ink-muted">
                  {total} {total === 1 ? "story" : "stories"}
                </p>
              ) : null}
            </div>

            {followingNeedsAuth ? (
              <EmptyState
                className="mt-8"
                icon={Users}
                title="Follow the writers you love"
                description="Sign in to build a personal feed of essays from writers you follow. It only takes a second."
                action={
                  <Link
                    to={`/signin?next=${encodeURIComponent("/?tab=following")}`}
                    className={buttonClass("primary", "md")}
                  >
                    Sign in to follow along
                  </Link>
                }
              />
            ) : authLoading && tab === "following" ? (
              <div>
                <PostCardSkeleton />
                <PostCardSkeleton />
                <PostCardSkeleton />
              </div>
            ) : feed.isPending ? (
              <div>
                <PostCardSkeleton />
                <PostCardSkeleton />
                <PostCardSkeleton />
                <PostCardSkeleton />
              </div>
            ) : feed.isError ? (
              <ErrorState
                className="mt-8"
                message={errorMessage(feed.error)}
                onRetry={() => void feed.refetch()}
              />
            ) : posts.length === 0 ? (
              <EmptyState
                className="mt-8"
                icon={q ? SearchX : tab === "following" ? Users : BookOpen}
                title={
                  q
                    ? "No stories matched that search"
                    : tab === "following"
                      ? "Your following feed is quiet"
                      : "No stories here yet"
                }
                description={
                  q
                    ? "Try a shorter phrase, a writer's name, or a broader topic."
                    : tab === "following"
                      ? "Follow a few writers from their profile or any story, and their new work will show up here."
                      : "Be the first to publish in this space — your essay could be the one that starts the conversation."
                }
                action={
                  q ? (
                    <Link to="/" className={buttonClass("secondary", "md")}>
                      Browse all stories
                    </Link>
                  ) : (
                    <Link
                      to={user ? "/write" : "/signup"}
                      className={buttonClass("primary", "md")}
                    >
                      <PenLine className="h-4 w-4" aria-hidden="true" />
                      {user ? "Write a story" : "Start writing"}
                    </Link>
                  )
                }
              />
            ) : (
              <>
                <div>
                  {posts.map((post) => (
                    <PostCard key={post.id} post={post} />
                  ))}
                </div>
                {feed.hasNextPage ? (
                  <div className="flex justify-center pt-9">
                    <button
                      type="button"
                      onClick={() => void feed.fetchNextPage()}
                      disabled={feed.isFetchingNextPage}
                      className={buttonClass("secondary", "md", "min-w-44")}
                    >
                      {feed.isFetchingNextPage ? "Loading more…" : "Load more stories"}
                    </button>
                  </div>
                ) : (
                  <p className="pt-9 text-center text-xs font-medium uppercase tracking-[0.16em] text-ink-muted">
                    You&apos;ve reached the end of the shelf
                  </p>
                )}
              </>
            )}
          </div>

          <Sidebar
            activeTag={tag}
            picks={picks.slice(1, 4)}
            picksLoading={trendingPreview.isPending}
          />
        </div>
      </section>
    </>
  );
}
