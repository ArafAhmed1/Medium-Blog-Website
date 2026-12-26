import { Link } from "react-router-dom";
import type { PostSummary } from "@inkwell/common";
import { Heart, MessageCircle } from "lucide-react";
import { formatCount, formatDate, readingTimeLabel } from "../lib/format";
import { Avatar } from "./ui/Avatar";
import { CoverImage } from "./CoverImage";
import { SnippetText } from "./SnippetText";

interface PostCardProps {
  post: PostSummary;
  /** Hide the cover on compact layouts such as a profile sidebar. */
  hideCover?: boolean;
}

export function PostCard({ post, hideCover = false }: PostCardProps) {
  const publishedLabel = formatDate(post.publishedAt ?? post.createdAt);

  return (
    <article className="group border-b border-line last:border-b-0">
      <Link
        to={`/blog/${post.slug}`}
        className={`grid grid-cols-1 gap-5 py-7 sm:items-start md:py-8 ${
          hideCover ? "" : "sm:grid-cols-[minmax(0,1fr)_176px] sm:gap-7"
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 text-[13px]">
            <Avatar name={post.author.name} src={post.author.avatarUrl} size="xs" />
            <span className="font-semibold text-ink">{post.author.name}</span>
            <span className="h-1 w-1 rounded-full bg-line-strong" aria-hidden="true" />
            <span className="text-ink-muted">{publishedLabel}</span>
          </div>

          <h3 className="mt-3 font-serif text-[25px] font-semibold leading-[1.14] tracking-[-0.025em] text-ink transition-colors duration-200 group-hover:text-accent-dark sm:text-[28px]">
            {post.title}
          </h3>

          {post.snippet ? (
            <SnippetText
              text={post.snippet}
              className="mt-2.5 line-clamp-2 text-[15px] leading-[1.65] text-ink-soft"
            />
          ) : post.excerpt ? (
            <p className="mt-2.5 line-clamp-2 text-[15px] leading-[1.65] text-ink-soft">
              {post.excerpt}
            </p>
          ) : null}

          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-ink-muted">
            <span className="rounded-full bg-paper-deep px-2.5 py-1 font-medium text-ink-soft">
              {readingTimeLabel(post.readingTime)}
            </span>

            {post.tags.slice(0, 2).map((tag) => (
              <span key={tag.slug} className="text-ink-muted">
                #{tag.name}
              </span>
            ))}

            {post.stats.likes > 0 || post.stats.comments > 0 ? (
              <span className="ml-auto flex items-center gap-3 text-ink-muted sm:ml-0">
                {post.stats.likes > 0 ? (
                  <span className="inline-flex items-center gap-1">
                    <Heart className="h-3.5 w-3.5" aria-hidden="true" />
                    {formatCount(post.stats.likes)}
                  </span>
                ) : null}
                {post.stats.comments > 0 ? (
                  <span className="inline-flex items-center gap-1">
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    {formatCount(post.stats.comments)}
                  </span>
                ) : null}
              </span>
            ) : null}
          </div>
        </div>

        {hideCover ? null : (
          <CoverImage
            src={post.coverImage}
            seed={post.title}
            alt=""
            className="aspect-[16/9] w-full rounded-2xl transition-shadow duration-300 group-hover:shadow-card sm:aspect-[4/3] sm:h-[132px] sm:w-[176px]"
          />
        )}
      </Link>
    </article>
  );
}

export function PostCardSkeleton() {
  return (
    <div className="flex gap-7 border-b border-line py-8">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2.5">
          <div className="skeleton h-6 w-6 rounded-full" />
          <div className="skeleton h-3.5 w-24 rounded-full" />
          <div className="skeleton h-3.5 w-16 rounded-full" />
        </div>
        <div className="skeleton mt-4 h-7 w-11/12 rounded-lg" />
        <div className="skeleton mt-2 h-7 w-3/5 rounded-lg" />
        <div className="skeleton mt-4 h-4 w-full rounded-md" />
        <div className="skeleton mt-2 h-4 w-4/5 rounded-md" />
        <div className="mt-5 flex gap-2">
          <div className="skeleton h-6 w-20 rounded-full" />
          <div className="skeleton h-6 w-16 rounded-full" />
        </div>
      </div>
      <div className="skeleton hidden h-[132px] w-[176px] shrink-0 rounded-2xl sm:block" />
    </div>
  );
}
