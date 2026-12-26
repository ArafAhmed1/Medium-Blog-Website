import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  BookOpen,
  CalendarDays,
  PenLine,
  Settings,
  UserRound,
} from "lucide-react";
import { useAuth } from "../context/auth-context";
import { ApiError, errorMessage } from "../lib/api";
import { formatCount, formatMonthYear } from "../lib/format";
import { useProfile, useProfilePosts } from "../lib/queries";
import { usePageTitle } from "../hooks/usePageTitle";
import { Avatar } from "../components/ui/Avatar";
import { buttonClass } from "../components/ui/buttonStyles";
import { FollowButton } from "../components/FollowButton";
import { PostCard, PostCardSkeleton } from "../components/PostCard";
import { EmptyState, ErrorState } from "../components/FeedStates";

function ProfileSkeleton() {
  return (
    <div>
      <section className="border-b border-line bg-paper-light/50">
        <div className="container-ink py-10 lg:py-14">
          <div className="flex flex-col gap-7 sm:flex-row sm:items-start sm:gap-9">
            <div className="skeleton h-24 w-24 rounded-full md:h-32 md:w-32" />
            <div className="min-w-0 flex-1">
              <div className="skeleton h-3 w-16 rounded-full" />
              <div className="skeleton mt-4 h-11 w-64 rounded-xl" />
              <div className="skeleton mt-3 h-4 w-28 rounded-full" />
              <div className="skeleton mt-5 h-4 w-full max-w-lg rounded-md" />
              <div className="skeleton mt-2 h-4 w-2/3 max-w-sm rounded-md" />
              <div className="mt-6 flex gap-6">
                <div className="skeleton h-6 w-20 rounded-full" />
                <div className="skeleton h-6 w-24 rounded-full" />
                <div className="skeleton h-6 w-24 rounded-full" />
              </div>
            </div>
          </div>
        </div>
      </section>
      <section className="container-ink py-10 lg:py-12">
        <div className="skeleton h-9 w-60 rounded-xl" />
        <div className="mt-8">
          <PostCardSkeleton />
          <PostCardSkeleton />
          <PostCardSkeleton />
        </div>
      </section>
    </div>
  );
}

function ProfileContent({ username }: { username: string }) {
  const { user: sessionUser } = useAuth();
  const [page, setPage] = useState(1);

  const profileQuery = useProfile(username);
  const postsQuery = useProfilePosts(username, page, 6);
  const profile = profileQuery.data;

  usePageTitle(profile ? `${profile.name} (@${profile.username})` : `@${username}`);

  if (profileQuery.isPending) return <ProfileSkeleton />;

  if (profileQuery.isError) {
    const status = profileQuery.error instanceof ApiError ? profileQuery.error.status : 0;
    if (status === 404) {
      return (
        <div className="container-ink flex min-h-[60vh] flex-col items-center justify-center py-20 text-center">
          <span className="flex h-20 w-20 items-center justify-center rounded-full bg-paper-deep text-ink-muted">
            <UserRound className="h-8 w-8" aria-hidden="true" />
          </span>
          <span className="eyebrow mt-6 text-accent-dark">404 · Writer not found</span>
          <h1 className="mt-3 max-w-2xl font-serif text-[40px] font-medium leading-[1.04] tracking-[-0.035em] text-ink sm:text-5xl">
            We couldn&apos;t find @{username}.
          </h1>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-ink-soft">
            That username may have changed, or the link might be mistyped. Plenty of other great
            writers are publishing on Inkwell right now.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/" className={buttonClass("primary", "md")}>
              Browse stories
            </Link>
            <Link to="/?tab=trending" className={buttonClass("secondary", "md")}>
              See what&apos;s trending
            </Link>
          </div>
        </div>
      );
    }
    return (
      <div className="container-ink py-16">
        <ErrorState
          title="This profile couldn't load"
          message={errorMessage(profileQuery.error)}
          onRetry={() => void profileQuery.refetch()}
        />
      </div>
    );
  }

  if (!profile) return null;

  const isSelf = profile.viewer.isSelf || sessionUser?.username === profile.username;
  const firstName = profile.name.split(" ")[0] || profile.username;
  const posts = postsQuery.data?.data ?? [];
  const meta = postsQuery.data?.meta;
  const totalStories = meta?.total ?? profile.stats.posts;

  function goToPage(nextPage: number) {
    if (nextPage < 1 || (meta && nextPage > meta.totalPages)) return;
    setPage(nextPage);
    document
      .getElementById("profile-stories")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <>
      <section className="border-b border-line bg-paper-light/50">
        <div className="container-ink py-10 lg:py-14">
          <div className="flex flex-col gap-7 sm:flex-row sm:items-start sm:gap-9">
            <Avatar
              name={profile.name}
              src={profile.avatarUrl}
              size="xl"
              className="shadow-card ring-4 ring-paper"
            />

            <div className="min-w-0 flex-1">
              <span className="eyebrow text-accent-dark">
                {isSelf ? "Your profile" : "Writer profile"}
              </span>

              <div className="mt-2 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h1 className="break-words font-serif text-[38px] font-medium leading-[1.02] tracking-[-0.035em] text-ink sm:text-[48px]">
                    {profile.name}
                  </h1>
                  <p className="mt-1.5 text-sm text-ink-muted">@{profile.username}</p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                  {isSelf ? (
                    <>
                      <Link to="/settings" className={buttonClass("secondary", "md")}>
                        <Settings className="h-4 w-4" aria-hidden="true" />
                        Edit profile
                      </Link>
                      <Link to="/write" className={buttonClass("primary", "md")}>
                        <PenLine className="h-4 w-4" aria-hidden="true" />
                        Write a story
                      </Link>
                    </>
                  ) : (
                    <FollowButton
                      username={profile.username}
                      authorName={profile.name}
                      size="md"
                      hideSelf={false}
                    />
                  )}
                </div>
              </div>

              {profile.bio ? (
                <p className="mt-4 max-w-2xl text-[16px] leading-[1.7] text-ink-soft">
                  {profile.bio}
                </p>
              ) : (
                <p className="mt-4 text-sm italic text-ink-muted">
                  {isSelf
                    ? "You haven't added a bio yet. Tell readers a little about yourself."
                    : `${firstName} hasn't written a bio yet.`}
                </p>
              )}

              <div className="mt-6 flex flex-wrap items-center gap-x-7 gap-y-3">
                <span className="inline-flex items-baseline gap-1.5">
                  <span className="font-serif text-[22px] font-semibold leading-none text-ink tabular-nums">
                    {formatCount(profile.stats.posts)}
                  </span>
                  <span className="text-[13px] text-ink-muted">
                    {profile.stats.posts === 1 ? "story" : "stories"}
                  </span>
                </span>
                <span className="inline-flex items-baseline gap-1.5">
                  <span className="font-serif text-[22px] font-semibold leading-none text-ink tabular-nums">
                    {formatCount(profile.stats.followers)}
                  </span>
                  <span className="text-[13px] text-ink-muted">
                    {profile.stats.followers === 1 ? "follower" : "followers"}
                  </span>
                </span>
                <span className="inline-flex items-baseline gap-1.5">
                  <span className="font-serif text-[22px] font-semibold leading-none text-ink tabular-nums">
                    {formatCount(profile.stats.following)}
                  </span>
                  <span className="text-[13px] text-ink-muted">following</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted">
                  <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                  Joined {formatMonthYear(profile.createdAt)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section
        id="profile-stories"
        className="container-ink scroll-mt-24 py-10 lg:py-12"
        aria-label={`Stories by ${profile.name}`}
      >
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-5">
          <div>
            <span className="eyebrow text-accent-dark">Published work</span>
            <h2 className="mt-1.5 font-serif text-3xl font-medium tracking-[-0.03em] text-ink sm:text-[34px]">
              Stories by {firstName}
            </h2>
          </div>
          {!postsQuery.isPending && !postsQuery.isError ? (
            <span className="text-xs font-medium uppercase tracking-[0.14em] text-ink-muted">
              {totalStories} {totalStories === 1 ? "story" : "stories"}
            </span>
          ) : null}
        </div>

        {postsQuery.isPending ? (
          <div>
            <PostCardSkeleton />
            <PostCardSkeleton />
            <PostCardSkeleton />
          </div>
        ) : postsQuery.isError ? (
          <ErrorState
            className="mt-8"
            title="These stories couldn't load"
            message={errorMessage(postsQuery.error)}
            onRetry={() => void postsQuery.refetch()}
          />
        ) : posts.length === 0 ? (
          <EmptyState
            className="mt-8 bg-paper-light shadow-card"
            icon={isSelf ? PenLine : BookOpen}
            title={
              isSelf
                ? "You haven't published a story yet"
                : `${firstName} hasn't published yet`
            }
            description={
              isSelf
                ? "Your published essays will collect here. Start a draft — you can keep it private for as long as you like."
                : "When they share their first essay, it will appear here. Follow along so you don't miss it."
            }
            action={
              isSelf ? (
                <Link to="/write" className={buttonClass("primary", "md")}>
                  <PenLine className="h-4 w-4" aria-hidden="true" />
                  Write your first story
                </Link>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className={postsQuery.isFetching ? "opacity-60 transition-opacity" : "transition-opacity"}>
              {posts.map((post) => (
                <PostCard key={post.id} post={post} />
              ))}
            </div>

            {meta && meta.totalPages > 1 ? (
              <nav
                aria-label="Story pages"
                className="mt-9 flex items-center justify-center gap-3"
              >
                <button
                  type="button"
                  onClick={() => goToPage(page - 1)}
                  disabled={page <= 1 || postsQuery.isFetching}
                  className={buttonClass("secondary", "sm")}
                >
                  Previous
                </button>
                <span className="px-2 text-xs font-medium text-ink-muted">
                  Page {meta.page} of {meta.totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => goToPage(page + 1)}
                  disabled={page >= meta.totalPages || postsQuery.isFetching}
                  className={buttonClass("secondary", "sm")}
                >
                  Next
                </button>
              </nav>
            ) : null}
          </>
        )}
      </section>
    </>
  );
}

export function ProfilePage() {
  const { username } = useParams<{ username: string }>();
  return <ProfileContent key={username ?? ""} username={username ?? ""} />;
}
