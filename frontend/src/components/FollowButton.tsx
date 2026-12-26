import { Link, useLocation } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { UserProfileResponse } from "@inkwell/common";
import { Check, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../context/auth-context";
import { api, ApiError, errorMessage } from "../lib/api";
import { queryKeys, useProfile } from "../lib/queries";
import { buttonClass } from "./ui/buttonStyles";

interface FollowButtonProps {
  username: string;
  authorName: string;
  size?: "sm" | "md";
  className?: string;
  /** Render nothing when viewing your own profile. */
  hideSelf?: boolean;
}

export function FollowButton({
  username,
  authorName,
  size = "sm",
  className = "",
  hideSelf = true,
}: FollowButtonProps) {
  const { user, isLoading: authLoading } = useAuth();
  const location = useLocation();
  const queryClient = useQueryClient();
  const profileQuery = useProfile(username);

  const mutation = useMutation({
    mutationFn: () =>
      api<{ following: boolean; followerCount: number }>(`/users/${username}/follow`, {
        method: "POST",
      }),
    onSuccess: (result) => {
      queryClient.setQueryData<UserProfileResponse>(queryKeys.profile(username), (old) => {
        if (!old) return old;
        return {
          user: {
            ...old.user,
            stats: { ...old.user.stats, followers: result.followerCount },
            viewer: { ...old.user.viewer, isFollowing: result.following },
          },
        };
      });
      void queryClient.invalidateQueries({ queryKey: ["posts", "feed"] });
      void queryClient.invalidateQueries({ queryKey: ["profile", username, "posts"] });
      toast.success(
        result.following
          ? `You're now following ${authorName.split(" ")[0]}.`
          : `Unfollowed ${authorName.split(" ")[0]}.`,
      );
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 401) {
        toast.error("Your session expired. Please sign in again.");
        return;
      }
      toast.error(errorMessage(error));
    },
  });

  if (authLoading) {
    return <div className={`skeleton h-9 w-24 rounded-full ${className}`} />;
  }

  const profile = profileQuery.data;
  if (profile?.viewer.isSelf && hideSelf) return null;

  if (!user) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return (
      <Link
        to={`/signin?next=${next}`}
        className={buttonClass("primary", size, className)}
        aria-label={`Sign in to follow ${authorName}`}
      >
        <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
        Follow
      </Link>
    );
  }

  if (profileQuery.isPending) {
    return <div className={`skeleton h-9 w-24 rounded-full ${className}`} />;
  }
  if (!profile) return null;

  const following = profile.viewer.isFollowing;

  return (
    <button
      type="button"
      aria-pressed={following}
      aria-label={following ? `Unfollow ${authorName}` : `Follow ${authorName}`}
      disabled={mutation.isPending}
      onClick={() => mutation.mutate()}
      className={buttonClass(following ? "secondary" : "primary", size, className)}
    >
      {following ? (
        <>
          <Check className="h-3.5 w-3.5 text-moss" aria-hidden="true" />
          {mutation.isPending ? "Updating…" : "Following"}
        </>
      ) : (
        <>
          <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
          {mutation.isPending ? "Following…" : "Follow"}
        </>
      )}
    </button>
  );
}
