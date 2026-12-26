import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CommentInput, CommentNode, PostDetail } from "@inkwell/common";
import { CornerDownRight, MessageCircle, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../context/auth-context";
import { api, errorMessage } from "../lib/api";
import { timeAgo } from "../lib/format";
import { queryKeys, useComments } from "../lib/queries";
import { Avatar } from "./ui/Avatar";
import { buttonClass } from "./ui/buttonStyles";
import { ConfirmDialog } from "./ConfirmDialog";
import { ErrorState } from "./FeedStates";

function countTree(comment: CommentNode): number {
  return 1 + comment.replies.reduce((total, reply) => total + countTree(reply), 0);
}

function CommentComposer({
  initialValue = "",
  pending,
  placeholder,
  submitLabel = "Post comment",
  autoFocus = false,
  onSubmit,
  onCancel,
}: {
  initialValue?: string;
  pending: boolean;
  placeholder: string;
  submitLabel?: string;
  autoFocus?: boolean;
  onSubmit: (content: string) => void;
  onCancel?: () => void;
}) {
  const [content, setContent] = useState(initialValue);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = content.trim();
    if (!trimmed) return;
    onSubmit(trimmed);
  }

  return (
    <form onSubmit={handleSubmit} className="mt-3">
      <textarea
        value={content}
        onChange={(event) => setContent(event.target.value)}
        rows={onCancel ? 3 : 4}
        maxLength={1000}
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full resize-y rounded-2xl border border-line bg-paper-light px-4 py-3 text-[15px] leading-relaxed text-ink placeholder:text-ink-muted/70 transition-colors focus:border-ink/40 focus:outline-none focus:ring-4 focus:ring-ink/5"
      />
      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="text-xs text-ink-muted">{content.length}/1,000</span>
        <div className="flex items-center gap-2">
          {onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              disabled={pending}
              className={buttonClass("ghost", "sm")}
            >
              Cancel
            </button>
          ) : null}
          <button
            type="submit"
            disabled={pending || !content.trim()}
            className={buttonClass(onCancel ? "primary" : "accent", "sm")}
          >
            {pending ? "Posting…" : submitLabel}
            {!pending ? <Send className="h-3.5 w-3.5" aria-hidden="true" /> : null}
          </button>
        </div>
      </div>
    </form>
  );
}

function CommentItem({
  comment,
  slug,
  postAuthorId,
  depth,
  replyTarget,
  setReplyTarget,
}: {
  comment: CommentNode;
  slug: string;
  postAuthorId: string;
  depth: number;
  replyTarget: string | null;
  setReplyTarget: (id: string | null) => void;
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const isReplying = replyTarget === comment.id;

  const replyMutation = useMutation({
    mutationFn: (content: string) => {
      const body: CommentInput = { content, parentId: comment.id };
      return api<{ comment: CommentNode }>(`/posts/${slug}/comments`, {
        method: "POST",
        body,
      });
    },
    onSuccess: () => {
      setReplyTarget(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.comments(slug) });
      queryClient.setQueryData<PostDetail>(queryKeys.post(slug), (old) =>
        old ? { ...old, stats: { ...old.stats, comments: old.stats.comments + 1 } } : old,
      );
      toast.success("Reply posted.");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const deleteMutation = useMutation({
    mutationFn: () => api<void>(`/comments/${comment.id}`, { method: "DELETE" }),
    onSuccess: () => {
      const removed = countTree(comment);
      setDeleteOpen(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.comments(slug) });
      queryClient.setQueryData<PostDetail>(queryKeys.post(slug), (old) =>
        old
          ? { ...old, stats: { ...old.stats, comments: Math.max(0, old.stats.comments - removed) } }
          : old,
      );
      if (replyTarget === comment.id) setReplyTarget(null);
      toast.success("Comment deleted.");
    },
    onError: (error) => {
      setDeleteOpen(false);
      toast.error(errorMessage(error));
    },
  });

  const canDelete = Boolean(
    user && (user.id === comment.author.id || user.id === postAuthorId),
  );
  const isStoryAuthor = comment.author.id === postAuthorId;

  return (
    <article>
      <div className="flex gap-3">
        <Link to={`/profile/${comment.author.username}`} aria-label={comment.author.name}>
          <Avatar name={comment.author.name} src={comment.author.avatarUrl} size="sm" />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]">
            <Link
              to={`/profile/${comment.author.username}`}
              className="font-semibold text-ink hover:text-accent-dark"
            >
              {comment.author.name}
            </Link>
            {isStoryAuthor ? (
              <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] text-accent-dark">
                Author
              </span>
            ) : null}
            <span className="text-ink-muted">·</span>
            <span className="text-xs text-ink-muted">{timeAgo(comment.createdAt)}</span>
          </div>
          <p className="mt-1.5 whitespace-pre-wrap text-[15px] leading-relaxed text-ink-soft">
            {comment.content}
          </p>
          <div className="mt-2.5 flex items-center gap-1">
            {user ? (
              <button
                type="button"
                onClick={() => setReplyTarget(isReplying ? null : comment.id)}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold text-ink-muted transition-colors hover:bg-paper-deep hover:text-ink"
              >
                <CornerDownRight className="h-3.5 w-3.5" aria-hidden="true" />
                Reply
              </button>
            ) : (
              <Link
                to={`/signin?next=${encodeURIComponent(`/blog/${slug}`)}`}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold text-ink-muted transition-colors hover:bg-paper-deep hover:text-ink"
              >
                <CornerDownRight className="h-3.5 w-3.5" aria-hidden="true" />
                Reply
              </Link>
            )}
            {canDelete ? (
              <button
                type="button"
                onClick={() => setDeleteOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold text-ink-muted transition-colors hover:bg-red-50 hover:text-red-600"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Delete
              </button>
            ) : null}
          </div>

          {isReplying && user ? (
            <div className="rounded-2xl border border-line bg-paper-light/60 p-3 sm:p-4">
              <p className="text-xs text-ink-muted">
                Replying to <span className="font-semibold text-ink">{comment.author.name}</span>
              </p>
              <CommentComposer
                pending={replyMutation.isPending}
                placeholder={`Reply to ${comment.author.name.split(" ")[0]}…`}
                submitLabel="Post reply"
                autoFocus
                onSubmit={(content) => replyMutation.mutate(content)}
                onCancel={() => setReplyTarget(null)}
              />
            </div>
          ) : null}
        </div>
      </div>

      {comment.replies.length > 0 ? (
        <div
          className={
            depth < 1
              ? "ml-4 mt-5 space-y-6 border-l border-line pl-4 sm:ml-5 sm:pl-6"
              : "ml-4 mt-5 space-y-6 border-l border-line/70 pl-4 sm:ml-5"
          }
        >
          {comment.replies.map((reply) => (
            <CommentItem
              key={reply.id}
              comment={reply}
              slug={slug}
              postAuthorId={postAuthorId}
              depth={depth + 1}
              replyTarget={replyTarget}
              setReplyTarget={setReplyTarget}
            />
          ))}
        </div>
      ) : null}

      <ConfirmDialog
        open={deleteOpen}
        title="Delete this comment?"
        description={
          comment.replies.length > 0
            ? "This will also remove every reply underneath it. This can't be undone."
            : "This can't be undone."
        }
        confirmLabel="Delete comment"
        loading={deleteMutation.isPending}
        onConfirm={() => deleteMutation.mutate()}
        onCancel={() => setDeleteOpen(false)}
      />
    </article>
  );
}

export function CommentSection({
  slug,
  postAuthorId,
}: {
  slug: string;
  postAuthorId: string;
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const commentsQuery = useComments(slug);
  const [replyTarget, setReplyTarget] = useState<string | null>(null);

  const addMutation = useMutation({
    mutationFn: (content: string) =>
      api<{ comment: CommentNode }>(`/posts/${slug}/comments`, {
        method: "POST",
        body: { content } satisfies CommentInput,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.comments(slug) });
      queryClient.setQueryData<PostDetail>(queryKeys.post(slug), (old) =>
        old ? { ...old, stats: { ...old.stats, comments: old.stats.comments + 1 } } : old,
      );
      toast.success("Comment posted.");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const total = commentsQuery.data?.total ?? 0;
  const signInHref = `/signin?next=${encodeURIComponent(`/blog/${slug}#comments`)}`;

  return (
    <section id="comments" aria-label="Comments" className="scroll-mt-28">
      <div className="flex items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <span className="eyebrow text-accent-dark">Discussion</span>
          <h2 className="mt-2 font-serif text-3xl font-medium tracking-[-0.025em] text-ink sm:text-4xl">
            Conversation
            {total > 0 ? (
              <span className="ml-2 align-middle font-sans text-base font-medium text-ink-muted">
                {total}
              </span>
            ) : null}
          </h2>
        </div>
        <MessageCircle className="mb-1 h-5 w-5 text-ink-muted" aria-hidden="true" />
      </div>

      {user ? (
        <div className="mt-6 flex gap-3">
          <Avatar name={user.name} src={user.avatarUrl} size="sm" className="mt-1 hidden sm:inline-flex" />
          <div className="min-w-0 flex-1">
            <CommentComposer
              pending={addMutation.isPending}
              placeholder="Add to the conversation…"
              onSubmit={(content) => addMutation.mutate(content)}
            />
          </div>
        </div>
      ) : (
        <div className="mt-6 flex flex-col items-start gap-4 rounded-2xl border border-line bg-paper-light p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-serif text-xl font-semibold tracking-[-0.015em] text-ink">
              Have a thought to add?
            </p>
            <p className="mt-1 text-sm text-ink-muted">
              Sign in to respond, ask a question, or share your own experience.
            </p>
          </div>
          <Link to={signInHref} className={buttonClass("primary", "sm", "shrink-0")}>
            Sign in to comment
          </Link>
        </div>
      )}

      <div className="mt-8">
        {commentsQuery.isPending ? (
          <div className="space-y-7">
            {[0, 1].map((item) => (
              <div key={item} className="flex gap-3">
                <div className="skeleton h-8 w-8 rounded-full" />
                <div className="flex-1">
                  <div className="skeleton h-3.5 w-32 rounded-full" />
                  <div className="skeleton mt-3 h-4 w-full rounded-md" />
                  <div className="skeleton mt-2 h-4 w-2/3 rounded-md" />
                </div>
              </div>
            ))}
          </div>
        ) : commentsQuery.isError ? (
          <ErrorState
            title="Comments couldn't load"
            message={errorMessage(commentsQuery.error)}
            onRetry={() => void commentsQuery.refetch()}
          />
        ) : commentsQuery.data && commentsQuery.data.data.length > 0 ? (
          <div className="space-y-8">
            {commentsQuery.data.data.map((comment) => (
              <CommentItem
                key={comment.id}
                comment={comment}
                slug={slug}
                postAuthorId={postAuthorId}
                depth={0}
                replyTarget={replyTarget}
                setReplyTarget={setReplyTarget}
              />
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-line-strong px-6 py-10 text-center">
            <p className="font-serif text-xl font-medium text-ink">No responses yet.</p>
            <p className="mt-1 text-sm text-ink-muted">
              {user
                ? "Be the first to leave a thoughtful note for the author."
                : "Sign in to be the first to respond to this story."}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
