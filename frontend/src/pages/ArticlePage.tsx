import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { PostDetail } from "@inkwell/common";
import {
  ArrowLeft,
  Bookmark,
  Heart,
  MessageCircle,
  PenLine,
  Share2,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../context/auth-context";
import { api, ApiError, errorMessage } from "../lib/api";
import { formatCount, formatDate, readingTimeLabel } from "../lib/format";
import { queryKeys, usePost } from "../lib/queries";
import { usePageTitle } from "../hooks/usePageTitle";
import { Avatar } from "../components/ui/Avatar";
import { buttonClass } from "../components/ui/buttonStyles";
import { CoverImage } from "../components/CoverImage";
import { Markdown } from "../components/Markdown";
import { CommentSection } from "../components/CommentSection";
import { FollowButton } from "../components/FollowButton";
import { ErrorState } from "../components/FeedStates";
import { ReadingProgress } from "../components/ScrollToTop";

interface StoryActionsProps {
  liked: boolean;
  bookmarked: boolean;
  likeCount: number;
  commentCount: number;
  onLike: () => void;
  onBookmark: () => void;
  onShare: () => void;
  variant: "rail" | "bar";
}

function StoryActions({
  liked,
  bookmarked,
  likeCount,
  commentCount,
  onLike,
  onBookmark,
  onShare,
  variant,
}: StoryActionsProps) {
  if (variant === "rail") {
    return (
      <div className="flex flex-col items-center gap-5">
        <button
          type="button"
          onClick={onLike}
          aria-pressed={liked}
          aria-label={liked ? "Remove appreciation" : "Appreciate this story"}
          title={liked ? "Appreciate" : "Appreciate this story"}
          className="group flex flex-col items-center gap-1.5"
        >
          <span
            className={`flex h-11 w-11 items-center justify-center rounded-full border transition-all duration-200 ${
              liked
                ? "border-accent bg-accent text-white shadow-[0_10px_20px_-10px_rgba(201,74,43,0.9)]"
                : "border-line bg-paper-light text-ink-soft group-hover:border-ink/40 group-hover:text-ink"
            }`}
          >
            <Heart className={`h-[18px] w-[18px] ${liked ? "fill-current" : ""}`} aria-hidden="true" />
          </span>
          <span className="text-[11px] font-semibold tabular-nums text-ink-muted">
            {formatCount(likeCount)}
          </span>
        </button>

        <a
          href="#comments"
          aria-label={`Jump to ${commentCount} responses`}
          title="Responses"
          className="group flex flex-col items-center gap-1.5"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-line bg-paper-light text-ink-soft transition-all duration-200 group-hover:border-ink/40 group-hover:text-ink">
            <MessageCircle className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
          <span className="text-[11px] font-semibold tabular-nums text-ink-muted">
            {formatCount(commentCount)}
          </span>
        </a>

        <button
          type="button"
          onClick={onBookmark}
          aria-pressed={bookmarked}
          aria-label={bookmarked ? "Remove from reading list" : "Save to reading list"}
          title={bookmarked ? "Saved" : "Save to reading list"}
          className="group flex flex-col items-center gap-1.5"
        >
          <span
            className={`flex h-11 w-11 items-center justify-center rounded-full border transition-all duration-200 ${
              bookmarked
                ? "border-moss bg-moss text-paper shadow-[0_10px_20px_-10px_rgba(36,61,53,0.9)]"
                : "border-line bg-paper-light text-ink-soft group-hover:border-ink/40 group-hover:text-ink"
            }`}
          >
            <Bookmark
              className={`h-[18px] w-[18px] ${bookmarked ? "fill-current" : ""}`}
              aria-hidden="true"
            />
          </span>
          <span className="text-[11px] font-semibold text-ink-muted">
            {bookmarked ? "Saved" : "Save"}
          </span>
        </button>

        <span className="h-px w-6 bg-line" aria-hidden="true" />

        <button
          type="button"
          onClick={onShare}
          aria-label="Share this story"
          title="Share"
          className="group flex flex-col items-center gap-1.5"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-line bg-paper-light text-ink-soft transition-all duration-200 group-hover:border-ink/40 group-hover:text-ink">
            <Share2 className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
          <span className="text-[11px] font-semibold text-ink-muted">Share</span>
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-1.5 rounded-2xl border border-line bg-paper-light p-2">
      <button
        type="button"
        onClick={onLike}
        aria-pressed={liked}
        aria-label={liked ? "Remove appreciation" : "Appreciate this story"}
        className={`inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full px-3 text-sm font-semibold transition-colors ${
          liked ? "bg-accent text-white" : "text-ink-soft hover:bg-paper-deep hover:text-ink"
        }`}
      >
        <Heart className={`h-4 w-4 ${liked ? "fill-current" : ""}`} aria-hidden="true" />
        {formatCount(likeCount)}
      </button>
      <a
        href="#comments"
        className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full px-3 text-sm font-semibold text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink"
      >
        <MessageCircle className="h-4 w-4" aria-hidden="true" />
        {formatCount(commentCount)}
      </a>
      <button
        type="button"
        onClick={onBookmark}
        aria-pressed={bookmarked}
        aria-label={bookmarked ? "Remove from reading list" : "Save to reading list"}
        className={`inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full px-3 text-sm font-semibold transition-colors ${
          bookmarked ? "bg-moss text-paper" : "text-ink-soft hover:bg-paper-deep hover:text-ink"
        }`}
      >
        <Bookmark className={`h-4 w-4 ${bookmarked ? "fill-current" : ""}`} aria-hidden="true" />
        {bookmarked ? "Saved" : "Save"}
      </button>
      <button
        type="button"
        onClick={onShare}
        aria-label="Share this story"
        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink"
      >
        <Share2 className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

function ArticleSkeleton() {
  return (
    <div className="container-ink py-12">
      <div className="mx-auto max-w-4xl">
        <div className="skeleton h-5 w-24 rounded-full" />
        <div className="skeleton mt-6 h-12 w-11/12 rounded-xl" />
        <div className="skeleton mt-3 h-12 w-3/4 rounded-xl" />
        <div className="mt-8 flex items-center gap-3 border-y border-line py-5">
          <div className="skeleton h-10 w-10 rounded-full" />
          <div>
            <div className="skeleton h-4 w-32 rounded-full" />
            <div className="skeleton mt-2 h-3 w-44 rounded-full" />
          </div>
        </div>
      </div>
      <div className="skeleton mx-auto mt-8 aspect-[16/8] max-w-5xl rounded-[28px]" />
      <div className="mx-auto mt-12 max-w-[720px] space-y-4">
        <div className="skeleton h-5 w-full rounded-md" />
        <div className="skeleton h-5 w-11/12 rounded-md" />
        <div className="skeleton h-5 w-full rounded-md" />
        <div className="skeleton h-5 w-4/5 rounded-md" />
        <div className="skeleton mt-8 h-8 w-1/2 rounded-lg" />
        <div className="skeleton h-5 w-full rounded-md" />
        <div className="skeleton h-5 w-10/12 rounded-md" />
      </div>
    </div>
  );
}

export function ArticlePage() {
  const { slug } = useParams<{ slug: string }>();
  const slugSafe = slug ?? "";
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const postQuery = usePost(slug);
  const post = postQuery.data;
  usePageTitle(post?.title);

  const likeMutation = useMutation<
    { liked: boolean; likeCount: number },
    Error,
    void,
    { previous?: PostDetail }
  >({
    mutationFn: () => api(`/posts/${slugSafe}/like`, { method: "POST" }),
    onMutate: async () => {
      const key = queryKeys.post(slugSafe);
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<PostDetail>(key);
      if (previous) {
        const liked = !previous.viewer.liked;
        queryClient.setQueryData<PostDetail>(key, {
          ...previous,
          viewer: { ...previous.viewer, liked },
          stats: {
            ...previous.stats,
            likes: Math.max(0, previous.stats.likes + (liked ? 1 : -1)),
          },
        });
      }
      return { ...(previous ? { previous } : {}) };
    },
    onSuccess: (data) => {
      queryClient.setQueryData<PostDetail>(queryKeys.post(slugSafe), (old) =>
        old
          ? {
              ...old,
              viewer: { ...old.viewer, liked: data.liked },
              stats: { ...old.stats, likes: data.likeCount },
            }
          : old,
      );
    },
    onError: (error, _variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKeys.post(slugSafe), context.previous);
      }
      if (error instanceof ApiError && error.status === 401) {
        toast.error("Your session expired. Please sign in again.");
        navigate(`/signin?next=${encodeURIComponent(`/blog/${slugSafe}`)}`);
      } else {
        toast.error(errorMessage(error));
      }
    },
  });

  const bookmarkMutation = useMutation<
    { bookmarked: boolean },
    Error,
    void,
    { previous?: PostDetail }
  >({
    mutationFn: () => api(`/posts/${slugSafe}/bookmark`, { method: "POST" }),
    onMutate: async () => {
      const key = queryKeys.post(slugSafe);
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<PostDetail>(key);
      if (previous) {
        queryClient.setQueryData<PostDetail>(key, {
          ...previous,
          viewer: { ...previous.viewer, bookmarked: !previous.viewer.bookmarked },
        });
      }
      return { ...(previous ? { previous } : {}) };
    },
    onSuccess: (data) => {
      queryClient.setQueryData<PostDetail>(queryKeys.post(slugSafe), (old) =>
        old ? { ...old, viewer: { ...old.viewer, bookmarked: data.bookmarked } } : old,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.bookmarks });
      toast.success(
        data.bookmarked ? "Saved to your reading list." : "Removed from your reading list.",
      );
    },
    onError: (error, _variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKeys.post(slugSafe), context.previous);
      }
      if (error instanceof ApiError && error.status === 401) {
        toast.error("Your session expired. Please sign in again.");
        navigate(`/signin?next=${encodeURIComponent(`/blog/${slugSafe}`)}`);
      } else {
        toast.error(errorMessage(error));
      }
    },
  });

  function requireSession(action: string): boolean {
    if (user) return true;
    toast(`${action} — sign in to join in.`);
    navigate(`/signin?next=${encodeURIComponent(`/blog/${slugSafe}`)}`);
    return false;
  }

  function handleLike() {
    if (!post || !requireSession("Appreciate stories")) return;
    likeMutation.mutate();
  }

  function handleBookmark() {
    if (!post || !requireSession("Save stories for later")) return;
    bookmarkMutation.mutate();
  }

  async function handleShare() {
    if (!post) return;
    const url = window.location.href;
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: post.title, text: post.excerpt, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast.success("Link copied to clipboard.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      try {
        await navigator.clipboard.writeText(url);
        toast.success("Link copied to clipboard.");
      } catch {
        toast.error("Couldn't copy the link automatically. Copy it from the address bar.");
      }
    }
  }

  if (postQuery.isPending) return <ArticleSkeleton />;

  if (postQuery.isError) {
    const status = postQuery.error instanceof ApiError ? postQuery.error.status : 0;
    if (status === 404) {
      return (
        <div className="container-ink flex min-h-[60vh] flex-col items-center justify-center py-20 text-center">
          <span className="eyebrow text-accent-dark">404 · Story not found</span>
          <h1 className="mt-4 max-w-2xl font-serif text-5xl font-medium leading-[1.02] tracking-[-0.035em] text-ink sm:text-6xl">
            This story has left the shelf.
          </h1>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-ink-soft">
            It may have been unpublished, deleted, or the link might be mistyped. There are plenty
            of other good reads waiting.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/" className={buttonClass("primary", "md")}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to the journal
            </Link>
            <Link to="/?tab=trending" className={buttonClass("secondary", "md")}>
              Browse trending stories
            </Link>
          </div>
        </div>
      );
    }
    return (
      <div className="container-ink py-16">
        <ErrorState
          title="This story couldn't load"
          message={errorMessage(postQuery.error)}
          onRetry={() => void postQuery.refetch()}
        />
      </div>
    );
  }

  if (!post) return null;

  const isOwner = user?.id === post.author.id;
  const publishedAt = post.publishedAt ?? post.createdAt;

  return (
    <>
      <ReadingProgress />
      <article className="pb-8">
        <header className="container-ink pt-10 md:pt-14">
          <div className="mx-auto max-w-4xl">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-muted transition-colors hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to stories
            </Link>

            {post.tags.length > 0 ? (
              <div className="mt-7 flex flex-wrap gap-2">
                {post.tags.map((tag) => (
                  <Link
                    key={tag.slug}
                    to={`/?tag=${tag.slug}`}
                    className="rounded-full border border-line bg-paper-light px-3 py-1 text-[11px] font-bold uppercase tracking-[0.13em] text-ink-soft transition-colors hover:border-ink/30 hover:text-ink"
                  >
                    {tag.name}
                  </Link>
                ))}
              </div>
            ) : null}

            <h1 className="mt-5 text-balance font-serif text-[38px] font-medium leading-[1.04] tracking-[-0.035em] text-ink sm:text-[52px] lg:text-[62px]">
              {post.title}
            </h1>

            {post.excerpt ? (
              <p className="mt-5 max-w-3xl font-serif text-xl italic leading-[1.5] text-ink-soft sm:text-[23px]">
                {post.excerpt}
              </p>
            ) : null}

            <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-y border-line py-4">
              <div className="flex items-center gap-3">
                <Link to={`/profile/${post.author.username}`} aria-label={post.author.name}>
                  <Avatar name={post.author.name} src={post.author.avatarUrl} size="md" />
                </Link>
                <div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <Link
                      to={`/profile/${post.author.username}`}
                      className="font-semibold text-ink transition-colors hover:text-accent-dark"
                    >
                      {post.author.name}
                    </Link>
                    <span className="h-1 w-1 rounded-full bg-line-strong" aria-hidden="true" />
                    <time dateTime={publishedAt} className="text-xs text-ink-muted">
                      {formatDate(publishedAt, "long")}
                    </time>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-ink-muted">
                    <span>{readingTimeLabel(post.readingTime)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatCount(post.stats.views)} views</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatCount(post.stats.likes)} appreciations</span>
                    {!post.published ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-accent-dark">Draft preview</span>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>

              {isOwner ? (
                <Link to={`/write/${post.slug}`} className={buttonClass("secondary", "sm")}>
                  <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
                  Edit story
                </Link>
              ) : (
                <FollowButton username={post.author.username} authorName={post.author.name} />
              )}
            </div>
          </div>
        </header>

        {post.coverImage ? (
          <div className="container-ink mt-8">
            <CoverImage
              src={post.coverImage}
              seed={post.title}
              alt=""
              priority
              className="mx-auto aspect-[16/8] max-w-5xl rounded-[28px] shadow-card"
            />
          </div>
        ) : null}

        <div className="container-ink mt-10 lg:mt-14">
          <div className="mx-auto grid max-w-5xl grid-cols-1 gap-8 lg:grid-cols-[52px_minmax(0,1fr)] xl:gap-12">
            <aside className="hidden lg:block" aria-label="Story actions">
              <div className="sticky top-28">
                <StoryActions
                  variant="rail"
                  liked={post.viewer.liked}
                  bookmarked={post.viewer.bookmarked}
                  likeCount={post.stats.likes}
                  commentCount={post.stats.comments}
                  onLike={handleLike}
                  onBookmark={handleBookmark}
                  onShare={() => void handleShare()}
                />
              </div>
            </aside>

            <div className="mx-auto w-full min-w-0 max-w-[720px]">
              <div id="story-body">
                <Markdown content={post.content} className="article-body" />
              </div>

              <div className="mt-10 lg:hidden">
                <StoryActions
                  variant="bar"
                  liked={post.viewer.liked}
                  bookmarked={post.viewer.bookmarked}
                  likeCount={post.stats.likes}
                  commentCount={post.stats.comments}
                  onLike={handleLike}
                  onBookmark={handleBookmark}
                  onShare={() => void handleShare()}
                />
              </div>

              {post.tags.length > 0 ? (
                <div className="mt-10 flex flex-wrap items-center gap-2 border-t border-line pt-7">
                  <span className="eyebrow mr-2 text-ink-muted">Filed under</span>
                  {post.tags.map((tag) => (
                    <Link
                      key={tag.slug}
                      to={`/?tag=${tag.slug}`}
                      className="rounded-full bg-paper-deep px-3 py-1.5 text-[13px] font-medium text-ink-soft transition-colors hover:bg-ink hover:text-paper"
                    >
                      #{tag.name}
                    </Link>
                  ))}
                </div>
              ) : null}

              <section className="mt-12 rounded-3xl border border-line bg-paper-light p-6 shadow-card sm:p-8">
                <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                  <Link to={`/profile/${post.author.username}`} className="shrink-0">
                    <Avatar name={post.author.name} src={post.author.avatarUrl} size="lg" />
                  </Link>
                  <div className="min-w-0 flex-1">
                    <span className="eyebrow text-accent-dark">Written by</span>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <Link
                          to={`/profile/${post.author.username}`}
                          className="font-serif text-2xl font-semibold tracking-[-0.02em] text-ink transition-colors hover:text-accent-dark"
                        >
                          {post.author.name}
                        </Link>
                        <p className="text-xs text-ink-muted">@{post.author.username}</p>
                      </div>
                      {isOwner ? (
                        <Link to="/dashboard" className={buttonClass("secondary", "sm")}>
                          Manage your stories
                        </Link>
                      ) : (
                        <FollowButton
                          username={post.author.username}
                          authorName={post.author.name}
                          size="md"
                        />
                      )}
                    </div>
                    {post.author.bio ? (
                      <p className="mt-3 text-[15px] leading-relaxed text-ink-soft">
                        {post.author.bio}
                      </p>
                    ) : null}
                    <Link
                      to={`/profile/${post.author.username}`}
                      className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-accent-dark transition-colors hover:text-accent"
                    >
                      View all stories by {post.author.name.split(" ")[0]}
                      <ArrowLeft className="h-3.5 w-3.5 rotate-180" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </section>

              <div className="mt-16">
                <CommentSection slug={post.slug} postAuthorId={post.author.id} />
              </div>
            </div>
          </div>
        </div>
      </article>
    </>
  );
}
