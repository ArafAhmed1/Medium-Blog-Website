import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type UseQueryOptions,
} from "@tanstack/react-query";
import type {
  CommentListResponse,
  NotificationItem,
  NotificationListResponse,
  PostDetail,
  PostListResponse,
  PostTab,
  TrendingTag,
  UnreadCountResponse,
  UserProfileResponse,
  UserStatsResponse,
} from "@inkwell/common";
import { api, buildQuery } from "./api";

export interface FeedParams {
  tab?: PostTab;
  q?: string;
  tag?: string;
  limit?: number;
}

export interface ProfilePostsParams {
  page?: number;
  limit?: number;
}

export const queryKeys = {
  feed: (params: FeedParams) => ["posts", "feed", params] as const,
  post: (slug: string) => ["posts", "detail", slug] as const,
  comments: (slug: string) => ["comments", slug] as const,
  trendingTags: ["tags", "trending"] as const,
  profile: (username: string) => ["profile", username] as const,
  profilePosts: (username: string, page: number) =>
    ["profile", username, "posts", page] as const,
  myPosts: (status: string) => ["me", "posts", status] as const,
  myStats: ["me", "stats"] as const,
  bookmarks: ["me", "bookmarks"] as const,
  notifications: ["notifications"] as const,
  notificationsUnread: ["notifications", "unread-count"] as const,
  notificationsPreview: ["notifications", "preview"] as const,
  notificationsList: (unreadOnly: boolean) => ["notifications", "list", { unreadOnly }] as const,
  sessions: ["auth", "sessions"] as const,
};

export function useFeed(params: FeedParams, enabled = true) {
  const limit = params.limit ?? 8;
  return useInfiniteQuery({
    queryKey: queryKeys.feed({ ...params, limit }),
    queryFn: ({ pageParam, signal }) =>
      api<PostListResponse>(
        `/posts${buildQuery({
          tab: params.tab,
          q: params.q,
          tag: params.tag,
          limit,
          page: pageParam,
        })}`,
        { signal },
      ),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => (lastPage.meta.hasMore ? lastPage.meta.page + 1 : undefined),
    enabled,
    staleTime: 45_000,
  });
}

export function usePost(
  slug: string | undefined,
  options?: Omit<UseQueryOptions<PostDetail, Error>, "queryKey" | "queryFn" | "enabled">,
) {
  return useQuery<PostDetail, Error>({
    queryKey: queryKeys.post(slug ?? ""),
    queryFn: async ({ signal }) => {
      const response = await api<{ post: PostDetail }>(`/posts/${slug}`, { signal });
      return response.post;
    },
    enabled: Boolean(slug),
    ...options,
  });
}

export function useComments(slug: string | undefined) {
  return useQuery({
    queryKey: queryKeys.comments(slug ?? ""),
    queryFn: ({ signal }) => api<CommentListResponse>(`/posts/${slug}/comments`, { signal }),
    enabled: Boolean(slug),
  });
}

export function useTrendingTags(limit = 10, enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.trendingTags, limit],
    queryFn: ({ signal }) =>
      api<{ data: TrendingTag[] }>(`/tags/trending${buildQuery({ limit })}`, { signal }),
    select: (response) => response.data,
    staleTime: 5 * 60_000,
    enabled,
  });
}

export function useProfile(username: string | undefined) {
  return useQuery({
    queryKey: queryKeys.profile(username ?? ""),
    queryFn: ({ signal }) =>
      api<UserProfileResponse>(`/users/${username}`, { signal }),
    enabled: Boolean(username),
    select: (response) => response.user,
  });
}

export function useProfilePosts(username: string | undefined, page = 1, limit = 6) {
  return useQuery({
    queryKey: queryKeys.profilePosts(username ?? "", page),
    queryFn: ({ signal }) =>
      api<PostListResponse>(
        `/users/${username}/posts${buildQuery({ page, limit })}`,
        { signal },
      ),
    enabled: Boolean(username),
    placeholderData: keepPreviousData,
  });
}

export function useMyPosts(status: "all" | "published" | "draft") {
  return useQuery({
    queryKey: queryKeys.myPosts(status),
    queryFn: ({ signal }) =>
      api<PostListResponse>(
        `/users/me/posts${buildQuery({ status, limit: 50 })}`,
        { signal },
      ),
  });
}

export function useMyStats() {
  return useQuery({
    queryKey: queryKeys.myStats,
    queryFn: ({ signal }) => api<UserStatsResponse>("/users/me/stats", { signal }),
    select: (response) => response.stats,
  });
}

export function useBookmarks() {
  return useQuery({
    queryKey: queryKeys.bookmarks,
    queryFn: ({ signal }) => api<PostListResponse>("/users/me/bookmarks", { signal }),
  });
}

/* -------------------------------------------------------------------------- */
/*                                Notifications                               */
/* -------------------------------------------------------------------------- */

export function useUnreadCount(enabled = true) {
  return useQuery({
    queryKey: queryKeys.notificationsUnread,
    queryFn: ({ signal }) =>
      api<UnreadCountResponse>("/notifications/unread-count", { signal }),
    select: (response) => response.unreadCount,
    enabled,
    refetchInterval: 30_000,
    staleTime: 15_000,
  });
}

export function useNotificationPreview(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.notificationsPreview,
    queryFn: ({ signal }) =>
      api<NotificationListResponse>(`/notifications${buildQuery({ limit: 6 })}`, { signal }),
    enabled,
    staleTime: 15_000,
  });
}

export function useNotificationsFeed(unreadOnly: boolean) {
  return useInfiniteQuery({
    queryKey: queryKeys.notificationsList(unreadOnly),
    queryFn: ({ pageParam, signal }) =>
      api<NotificationListResponse>(
        `/notifications${buildQuery({
          page: pageParam,
          limit: 20,
          unread: unreadOnly ? "true" : undefined,
        })}`,
        { signal },
      ),
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.meta.hasMore ? lastPage.meta.page + 1 : undefined,
  });
}

function patchNotificationItem(
  item: NotificationItem,
  id: string,
  patch: Partial<NotificationItem>,
): NotificationItem {
  return item.id === id ? { ...item, ...patch } : item;
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<{ updated: number; unreadCount: number }>("/notifications/read-all", {
        method: "POST",
      }),
    onSuccess: (result) => {
      queryClient.setQueryData<UnreadCountResponse>(queryKeys.notificationsUnread, {
        unreadCount: result.unreadCount,
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
    },
  });
}

export function useMarkNotificationRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<UnreadCountResponse>(`/notifications/${id}/read`, { method: "POST" }),
    onSuccess: (result, id) => {
      queryClient.setQueryData<UnreadCountResponse>(queryKeys.notificationsUnread, {
        unreadCount: result.unreadCount,
      });
      queryClient.setQueryData<NotificationListResponse>(
        queryKeys.notificationsPreview,
        (current) =>
          current
            ? {
                ...current,
                unreadCount: result.unreadCount,
                data: current.data.map((item) => patchNotificationItem(item, id, { read: true })),
              }
            : current,
      );
      queryClient.setQueriesData<InfiniteData<NotificationListResponse>>(
        { queryKey: ["notifications", "list"] },
        (current) =>
          current
            ? {
                ...current,
                pages: current.pages.map((page) => ({
                  ...page,
                  unreadCount: result.unreadCount,
                  data: page.data.map((item) => patchNotificationItem(item, id, { read: true })),
                })),
              }
            : current,
      );
    },
  });
}
