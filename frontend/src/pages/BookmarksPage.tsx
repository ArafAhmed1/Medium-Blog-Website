import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { PostDetail, PostListResponse, PostSummary } from "@inkwell/common";
import { ArrowRight, Bookmark, BookmarkX, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "../lib/api";
import { formatDate, readingTimeLabel } from "../lib/format";
import { queryKeys, useBookmarks } from "../lib/queries";
import { usePageTitle } from "../hooks/usePageTitle";
import { Avatar } from "../components/ui/Avatar";
import { buttonClass } from "../components/ui/buttonStyles";
import { CoverImage } from "../components/CoverImage";
import { EmptyState, ErrorState } from "../components/FeedStates";

function BookmarkSkeleton() {
  return (
    <div className="overflow-hidden rounded-3xl border border-line bg-paper-light shadow-card">
      <div className="skeleton aspect-[16/9] w-full" />
      <div className="p-6">
        <div className="skeleton h-3 w-24 rounded-full" />
        <div className="skeleton mt-3 h-7 w-11/12 rounded-lg" />
        <div className="skeleton mt-2 h-7 w-2/3 rounded-lg" />
        <div className="skeleton mt-4 h-4 w-full rounded-md" />
        <div className="skeleton mt-2 h-4 w-4/5 rounded-md" />
        <div className="mt-6 flex items-center gap-3 border-t border-line pt-4">
          <div className="skeleton h-8 w-8 rounded-full" />
          <div className="skeleton h-4 w-28 rounded-full" />
        </div>
      </div>
    </div>
  );
}

export function BookmarksPage() {
  usePageTitle("Reading list");
  const queryClient = useQueryClient();
  const bookmarksQuery = useBookmarks();
  const posts = bookmarksQuery.data?.data ?? [];

  const removeMutation = useMutation<
    { bookmarked: boolean },
    Error,
    PostSummary,
    { previous?: PostListResponse }
  >({
    mutationFn: (post) =>
      api<{ bookmarked: boolean }>(`/posts/${post.slug}/bookmark`, { method: "POST" }),
    onMutate: async (post) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.bookmarks });
      const previous = queryClient.getQueryData<PostListResponse>(queryKeys.bookmarks);
      if (previous) {
        queryClient.setQueryData<PostListResponse>(queryKeys.bookmarks, {
          ...previous,
          data: previous.data.filter((item) => item.id !== post.id),
          meta: {
            ...previous.meta,
            total: Math.max(0, previous.meta.total - 1),
          },
        });
      }
      return { ...(previous ? { previous } : {}) };
    },
    onSuccess: (data, post) => {
      if (data.bookmarked) {
        // The server toggled it back on (for example, a double click) — resync.
        void queryClient.invalidateQueries({ queryKey: queryKeys.bookmarks });
        return;
      }
      queryClient.setQueryData<PostDetail>(queryKeys.post(post.slug), (old) =>
        old ? { ...old, viewer: { ...old.viewer, bookmarked: false } } : old,
      );
      toast.success("Removed from your reading list.");
    },
    onError: (error, _post, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKeys.bookmarks, context.previous);
      }
      toast.error(errorMessage(error));
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.bookmarks });
    },
  });

  return (
    <>
      <section className="border-b border-line bg-paper-light/50">
        <div className="container-ink py-10 lg:py-12">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <span className="eyebrow text-accent-dark">Reading list</span>
              <h1 className="mt-2 font-serif text-[40px] font-medium leading-[1.02] tracking-[-0.035em] text-ink sm:text-[48px]">
                Saved for later.
              </h1>
              <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-ink-soft">
                The essays you&apos;ve tucked away for a quiet moment. They&apos;ll be here when
                you&apos;re ready.
              </p>
            </div>
            {!bookmarksQuery.isPending && !bookmarksQuery.isError ? (
              <span className="inline-flex w-fit items-center gap-2 rounded-full border border-line bg-paper-light px-4 py-2 text-[13px] font-semibold text-ink-soft">
                <Bookmark className="h-3.5 w-3.5 text-moss" aria-hidden="true" />
                {posts.length} {posts.length === 1 ? "story saved" : "stories saved"}
              </span>
            ) : null}
          </div>
        </div>
      </section>

      <section className="container-ink py-10 lg:py-12">
        {bookmarksQuery.isPending ? (
          <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
            <BookmarkSkeleton />
            <BookmarkSkeleton />
            <BookmarkSkeleton />
          </div>
        ) : bookmarksQuery.isError ? (
          <ErrorState
            title="Your reading list couldn't load"
            message={errorMessage(bookmarksQuery.error)}
            onRetry={() => void bookmarksQuery.refetch()}
          />
        ) : posts.length === 0 ? (
          <div className="mx-auto max-w-xl">
            <EmptyState
              icon={Bookmark}
              title="Your reading list is waiting"
              description="Tap the bookmark on any story to keep it here. Good essays deserve a second, slower read."
              action={
                <div className="flex flex-wrap justify-center gap-2.5">
                  <Link to="/" className={buttonClass("primary", "md")}>
                    Browse stories
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link to="/?tab=trending" className={buttonClass("secondary", "md")}>
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    See what&apos;s trending
                  </Link>
                </div>
              }
              className="bg-paper-light shadow-card"
            />
          </div>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
            {posts.map((post) => (
              <article
                key={post.id}
                className="group flex flex-col overflow-hidden rounded-3xl border border-line bg-paper-light shadow-card transition-all duration-300 hover:-translate-y-1 hover:shadow-float"
              >
                <Link
                  to={`/blog/${post.slug}`}
                  className="block overflow-hidden"
                  aria-label={`Read ${post.title}`}
                >
                  <CoverImage
                    src={post.coverImage}
                    seed={post.title}
                    alt=""
                    className="aspect-[16/9] w-full"
                  />
                </Link>

                <div className="flex flex-1 flex-col p-5 sm:p-6">
                  {post.tags.length > 0 ? (
                    <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[10px] font-bold uppercase tracking-[0.14em] text-accent-dark">
                      {post.tags.slice(0, 3).map((tag) => (
                        <Link
                          key={tag.slug}
                          to={`/?tag=${tag.slug}`}
                          className="transition-colors hover:text-accent"
                        >
                          {tag.name}
                        </Link>
                      ))}
                    </div>
                  ) : null}

                  <h2 className="mt-2 font-serif text-[24px] font-semibold leading-[1.16] tracking-[-0.02em] text-ink">
                    <Link to={`/blog/${post.slug}`} className="transition-colors hover:text-accent-dark">
                      {post.title}
                    </Link>
                  </h2>

                  {post.excerpt ? (
                    <p className="mt-2.5 line-clamp-2 text-sm leading-relaxed text-ink-soft">
                      {post.excerpt}
                    </p>
                  ) : null}

                  <div className="mt-auto pt-5">
                    <div className="flex items-center gap-2.5 border-t border-line pt-4">
                      <Avatar name={post.author.name} src={post.author.avatarUrl} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-ink">
                          {post.author.name}
                        </p>
                        <p className="truncate text-xs text-ink-muted">
                          {readingTimeLabel(post.readingTime)} ·{" "}
                          {formatDate(post.publishedAt ?? post.createdAt)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeMutation.mutate(post)}
                        disabled={removeMutation.isPending && removeMutation.variables?.id === post.id}
                        aria-label={`Remove ${post.title} from your reading list`}
                        title="Remove from reading list"
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-accent-soft hover:text-accent-dark disabled:opacity-50"
                      >
                        <BookmarkX className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
