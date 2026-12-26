import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { PostSummary } from "@inkwell/common";
import {
  BookOpen,
  Eye,
  FileText,
  Heart,
  Layers,
  MessageCircle,
  PencilLine,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../context/auth-context";
import { api, ApiError, errorMessage } from "../lib/api";
import { formatCount, formatDate, readingTimeLabel } from "../lib/format";
import { queryKeys, useMyPosts, useMyStats } from "../lib/queries";
import { usePageTitle } from "../hooks/usePageTitle";
import { CoverImage } from "../components/CoverImage";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { EmptyState, ErrorState } from "../components/FeedStates";
import { buttonClass } from "../components/ui/buttonStyles";

type StatusFilter = "all" | "published" | "draft";

const filters: Array<{ id: StatusFilter; label: string }> = [
  { id: "all", label: "All stories" },
  { id: "published", label: "Published" },
  { id: "draft", label: "Drafts" },
];

function StoryRowSkeleton() {
  return (
    <div className="flex flex-col gap-4 border-b border-line py-6 last:border-b-0 sm:flex-row sm:items-center">
      <div className="skeleton aspect-[16/10] w-full rounded-2xl sm:w-36" />
      <div className="min-w-0 flex-1">
        <div className="skeleton h-5 w-20 rounded-full" />
        <div className="skeleton mt-3 h-6 w-3/4 rounded-lg" />
        <div className="skeleton mt-3 h-4 w-1/2 rounded-md" />
      </div>
      <div className="flex gap-2">
        <div className="skeleton h-9 w-24 rounded-full" />
        <div className="skeleton h-9 w-9 rounded-full" />
      </div>
    </div>
  );
}

function StatusBadge({ published }: { published: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] ${
        published ? "bg-moss-light text-moss" : "bg-paper-deep text-ink-soft"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${published ? "bg-moss" : "bg-ink-muted"}`}
        aria-hidden="true"
      />
      {published ? "Published" : "Draft"}
    </span>
  );
}

function StatCard({
  label,
  value,
  icon,
  loading,
}: {
  label: string;
  value: number | undefined;
  icon: ReactNode;
  loading: boolean;
}) {
  return (
    <div className="rounded-2xl border border-line bg-paper-light px-5 py-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink-muted">
          {label}
        </span>
        <span className="text-ink-muted" aria-hidden="true">
          {icon}
        </span>
      </div>
      {loading ? (
        <div className="skeleton mt-2.5 h-8 w-16 rounded-lg" />
      ) : (
        <p className="mt-1.5 font-serif text-[32px] font-semibold leading-none tracking-[-0.02em] text-ink">
          {value === undefined ? "—" : formatCount(value)}
        </p>
      )}
    </div>
  );
}

export function DashboardPage() {
  usePageTitle("Your stories");
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [deleteTarget, setDeleteTarget] = useState<PostSummary | null>(null);

  const statsQuery = useMyStats();
  const postsQuery = useMyPosts(filter);
  const stats = statsQuery.data;
  const posts = postsQuery.data?.data ?? [];
  const total = postsQuery.data?.meta.total ?? posts.length;

  const deleteMutation = useMutation<void, Error, PostSummary>({
    mutationFn: (post) => api<void>(`/posts/${post.slug}`, { method: "DELETE" }),
    onSuccess: (_data, post) => {
      setDeleteTarget(null);
      queryClient.removeQueries({ queryKey: queryKeys.post(post.slug) });
      void queryClient.invalidateQueries({ queryKey: ["me", "posts"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.myStats });
      void queryClient.invalidateQueries({ queryKey: ["posts", "feed"] });
      void queryClient.invalidateQueries({ queryKey: ["profile"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.trendingTags });
      toast.success("Story deleted.");
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 404) {
        setDeleteTarget(null);
        void queryClient.invalidateQueries({ queryKey: ["me", "posts"] });
      }
      toast.error(errorMessage(error));
    },
  });

  const firstName = user?.name.split(" ")[0] ?? "writer";

  return (
    <>
      <section className="border-b border-line bg-paper-light/50">
        <div className="container-ink py-10 lg:py-12">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <span className="eyebrow text-accent-dark">Writer&apos;s desk</span>
              <h1 className="mt-2 font-serif text-[40px] font-medium leading-[1.02] tracking-[-0.035em] text-ink sm:text-[48px]">
                Your stories, {firstName}.
              </h1>
              <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-ink-soft">
                Drafts, published essays, and everything in between — all in one quiet place.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              {user ? (
                <Link to={`/profile/${user.username}`} className={buttonClass("secondary", "md")}>
                  View profile
                </Link>
              ) : null}
              <Link to="/write" className={buttonClass("primary", "md")}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                New story
              </Link>
            </div>
          </div>

          <div className="mt-9 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
            <StatCard
              label="Published"
              value={stats?.publishedPosts}
              loading={statsQuery.isPending}
              icon={<FileText className="h-4 w-4" />}
            />
            <StatCard
              label="Drafts"
              value={stats?.drafts}
              loading={statsQuery.isPending}
              icon={<Layers className="h-4 w-4" />}
            />
            <StatCard
              label="Total views"
              value={stats?.totalViews}
              loading={statsQuery.isPending}
              icon={<Eye className="h-4 w-4" />}
            />
            <StatCard
              label="Appreciations"
              value={stats?.totalLikes}
              loading={statsQuery.isPending}
              icon={<Heart className="h-4 w-4" />}
            />
            <StatCard
              label="Responses"
              value={stats?.totalComments}
              loading={statsQuery.isPending}
              icon={<MessageCircle className="h-4 w-4" />}
            />
          </div>
          {statsQuery.isError ? (
            <p className="mt-3 text-xs text-ink-muted">
              Your stats are taking a moment to load. Your stories below are still up to date.
            </p>
          ) : null}
        </div>
      </section>

      <section className="container-ink py-10 lg:py-12">
        <div className="flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex w-fit rounded-full border border-line bg-paper-light p-1">
            {filters.map((item) => {
              const active = filter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(item.id)}
                  className={`rounded-full px-4 py-2 text-[13px] font-semibold transition-colors ${
                    active
                      ? "bg-ink text-paper"
                      : "text-ink-soft hover:bg-paper-deep hover:text-ink"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          {!postsQuery.isPending && !postsQuery.isError ? (
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-ink-muted">
              {total} {total === 1 ? "story" : "stories"}
            </p>
          ) : null}
        </div>

        {postsQuery.isPending ? (
          <div>
            <StoryRowSkeleton />
            <StoryRowSkeleton />
            <StoryRowSkeleton />
          </div>
        ) : postsQuery.isError ? (
          <ErrorState
            className="mt-8"
            title="Your stories couldn't load"
            message={errorMessage(postsQuery.error)}
            onRetry={() => void postsQuery.refetch()}
          />
        ) : posts.length === 0 ? (
          filter === "draft" ? (
            <EmptyState
              className="mt-8"
              icon={Layers}
              title="No drafts in progress"
              description="Every story starts as a draft. Begin something new and it will wait for you right here."
              action={
                <Link to="/write" className={buttonClass("primary", "md")}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Start a draft
                </Link>
              }
            />
          ) : filter === "published" ? (
            <EmptyState
              className="mt-8"
              icon={BookOpen}
              title="Nothing published yet"
              description="When you're ready, hit publish from the editor. Your essay will appear here and across Inkwell."
              action={
                <Link to="/write" className={buttonClass("primary", "md")}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Write a story
                </Link>
              }
            />
          ) : (
            <EmptyState
              className="mt-8"
              icon={PencilLine}
              title="Your desk is clear"
              description="You haven't written anything yet. Start with a half-formed thought — the editor will help with the rest."
              action={
                <Link to="/write" className={buttonClass("primary", "md")}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Write your first story
                </Link>
              }
            />
          )
        ) : (
          <div>
            {posts.map((post) => {
              const storyHref = post.published ? `/blog/${post.slug}` : `/write/${post.slug}`;
              return (
                <article
                  key={post.id}
                  className="flex flex-col gap-4 border-b border-line py-6 last:border-b-0 sm:flex-row sm:items-center sm:gap-6"
                >
                  <Link
                    to={storyHref}
                    className="block shrink-0 overflow-hidden rounded-2xl sm:w-40"
                    tabIndex={-1}
                    aria-hidden="true"
                  >
                    <CoverImage
                      src={post.coverImage}
                      seed={post.title}
                      alt=""
                      className="aspect-[16/10] w-full sm:h-[96px]"
                    />
                  </Link>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge published={post.published} />
                      <span className="text-xs text-ink-muted">
                        {post.published ? "Published" : "Last edited"}{" "}
                        {formatDate(post.published ? (post.publishedAt ?? post.createdAt) : post.updatedAt)}
                      </span>
                    </div>

                    <h2 className="mt-2 font-serif text-[22px] font-semibold leading-[1.2] tracking-[-0.02em] text-ink sm:text-2xl">
                      <Link to={storyHref} className="transition-colors hover:text-accent-dark">
                        {post.title}
                      </Link>
                    </h2>

                    {post.excerpt ? (
                      <p className="mt-1.5 line-clamp-1 text-sm leading-relaxed text-ink-soft">
                        {post.excerpt}
                      </p>
                    ) : null}

                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
                      <span>{readingTimeLabel(post.readingTime)}</span>
                      {post.published ? (
                        <>
                          <span className="inline-flex items-center gap-1.5">
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            {formatCount(post.stats.views)} views
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <Heart className="h-3.5 w-3.5" aria-hidden="true" />
                            {formatCount(post.stats.likes)}
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            {formatCount(post.stats.comments)}
                          </span>
                        </>
                      ) : (
                        <span>Only visible to you</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 sm:flex-col sm:items-stretch lg:flex-row lg:items-center">
                    <Link to={`/write/${post.slug}`} className={buttonClass("secondary", "sm")}>
                      <PencilLine className="h-3.5 w-3.5" aria-hidden="true" />
                      {post.published ? "Edit" : "Continue"}
                    </Link>
                    {post.published ? (
                      <Link to={`/blog/${post.slug}`} className={buttonClass("ghost", "sm")}>
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        View
                      </Link>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(post)}
                      aria-label={`Delete ${post.title}`}
                      title="Delete story"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete this story?"
        description={
          deleteTarget
            ? `“${deleteTarget.title}” will be permanently removed along with its appreciations, responses, and saves. This can't be undone.`
            : ""
        }
        confirmLabel="Delete story"
        loading={deleteMutation.isPending}
        onCancel={() => {
          if (!deleteMutation.isPending) setDeleteTarget(null);
        }}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget);
        }}
      />
    </>
  );
}
