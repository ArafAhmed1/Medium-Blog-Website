import { z } from "zod";

/* -------------------------------------------------------------------------- */
/*                              Primitive schemas                             */
/* -------------------------------------------------------------------------- */

export const USERNAME_REGEX = /^[a-z0-9_]{3,24}$/;

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    USERNAME_REGEX,
    "Use 3–24 characters: lowercase letters, numbers, or underscores.",
  );

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address."));

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(72, "Password must be 72 characters or fewer.");

export const tagSchema = z
  .string()
  .trim()
  .min(2, "Tags need at least 2 characters.")
  .max(24, "Tags can be at most 24 characters.")
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9 .+#-]*$/,
    "Tags can use letters, numbers, spaces, and . + # - only.",
  );

const imageUrlSchema = z.union([
  z.url({ protocol: /^https?$/, error: "Enter a valid http(s) image URL." }),
  z.literal(""),
]);

/* -------------------------------------------------------------------------- */
/*                                   Auth                                     */
/* -------------------------------------------------------------------------- */

export const signupInput = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(60),
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
});
export type SignupInput = z.infer<typeof signupInput>;

export const signinInput = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password."),
});
export type SigninInput = z.infer<typeof signinInput>;

export const changePasswordInput = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password."),
    newPassword: passwordSchema,
  })
  .refine((value) => value.currentPassword !== value.newPassword, {
    message: "Choose a password that's different from your current one.",
    path: ["newPassword"],
  });
export type ChangePasswordInput = z.infer<typeof changePasswordInput>;

export const updateProfileInput = z
  .object({
    name: z.string().trim().min(2).max(60).optional(),
    username: usernameSchema.optional(),
    bio: z.string().trim().max(280, "Bio can be at most 280 characters.").optional(),
    avatarUrl: imageUrlSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update.",
  });
export type UpdateProfileInput = z.infer<typeof updateProfileInput>;

/* -------------------------------------------------------------------------- */
/*                                   Posts                                    */
/* -------------------------------------------------------------------------- */

const postFields = {
  title: z.string().trim().min(1, "Give your story a title.").max(120),
  content: z.string().max(100_000, "Stories can be at most 100,000 characters."),
  excerpt: z.string().trim().max(240, "Excerpt can be at most 240 characters."),
  coverImage: imageUrlSchema,
  tags: z.array(tagSchema).max(5, "Use up to 5 tags."),
  published: z.boolean(),
};

export const createPostInput = z.object({
  title: postFields.title,
  content: postFields.content.default(""),
  excerpt: postFields.excerpt.optional().default(""),
  coverImage: postFields.coverImage.optional(),
  tags: postFields.tags.optional().default([]),
  published: postFields.published.optional().default(false),
});
export type CreatePostInput = z.input<typeof createPostInput>;
export type CreatePostPayload = z.output<typeof createPostInput>;
export type UpdatePostPayload = z.output<typeof updatePostInput>;

export const updatePostInput = z
  .object(postFields)
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update.",
  });
export type UpdatePostInput = z.infer<typeof updatePostInput>;

export const postTabSchema = z.enum(["latest", "trending", "following"]);
export type PostTab = z.infer<typeof postTabSchema>;

export const PAGE_SIZE_DEFAULT = 8;
export const PAGE_SIZE_MAX = 50;

export const commentInput = z.object({
  content: z
    .string()
    .trim()
    .min(1, "Write something before posting.")
    .max(1000, "Comments can be at most 1,000 characters."),
  parentId: z.string().min(1).optional(),
});
export type CommentInput = z.infer<typeof commentInput>;

/* -------------------------------------------------------------------------- */
/*                                  DTO types                                 */
/* -------------------------------------------------------------------------- */

export interface AuthorSummary {
  id: string;
  name: string;
  username: string;
  bio: string;
  avatarUrl: string | null;
}

export interface SessionUser extends AuthorSummary {
  email: string;
  createdAt: string;
}

export interface TagSummary {
  name: string;
  slug: string;
}

export interface PostStats {
  likes: number;
  comments: number;
  views: number;
}

export interface ViewerState {
  liked: boolean;
  bookmarked: boolean;
}

export interface PostSummary {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  /** Search-only highlighted extract, delimited by « and ». */
  snippet?: string;
  coverImage: string | null;
  published: boolean;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  readingTime: number;
  author: AuthorSummary;
  tags: TagSummary[];
  stats: PostStats;
  viewer: ViewerState;
}

export interface PostDetail extends PostSummary {
  content: string;
}

export interface CommentNode {
  id: string;
  content: string;
  createdAt: string;
  author: AuthorSummary;
  parentId: string | null;
  replies: CommentNode[];
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
}

export interface PostListResponse {
  data: PostSummary[];
  meta: PaginationMeta;
}

export interface PostResponse {
  post: PostDetail;
}

export interface CommentListResponse {
  data: CommentNode[];
  total: number;
}

export interface TrendingTag extends TagSummary {
  count: number;
}

export interface UserProfileResponse {
  user: AuthorSummary & {
    createdAt: string;
    stats: {
      posts: number;
      followers: number;
      following: number;
    };
    viewer: {
      isFollowing: boolean;
      isSelf: boolean;
    };
  };
}

export interface UserStatsResponse {
  stats: {
    totalPosts: number;
    publishedPosts: number;
    drafts: number;
    totalViews: number;
    totalLikes: number;
    totalComments: number;
  };
}

/* -------------------------------------------------------------------------- */
/*                         Sessions & account security                        */
/* -------------------------------------------------------------------------- */

export interface SessionInfo {
  id: string;
  /** True for the session that made this request. */
  current: boolean;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
}

export interface SessionListResponse {
  data: SessionInfo[];
}

/* -------------------------------------------------------------------------- */
/*                               Notifications                                */
/* -------------------------------------------------------------------------- */

export const NOTIFICATION_TYPES = [
  "LIKE",
  "COMMENT",
  "REPLY",
  "FOLLOW",
  "NEW_POST",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface NotificationItem {
  id: string;
  type: NotificationType;
  read: boolean;
  createdAt: string;
  actor: AuthorSummary;
  post: { slug: string; title: string } | null;
  comment: { id: string; excerpt: string } | null;
}

export interface NotificationListResponse {
  data: NotificationItem[];
  meta: PaginationMeta;
  unreadCount: number;
}

export interface UnreadCountResponse {
  unreadCount: number;
}

/* -------------------------------------------------------------------------- */
/*                                   Search                                   */
/* -------------------------------------------------------------------------- */

export interface SearchHit extends PostSummary {
  snippet: string;
}

export interface SearchPerson extends AuthorSummary {
  stats: {
    followers: number;
    posts: number;
  };
}

export interface SearchResponse {
  query: string;
  posts: SearchHit[];
  people: SearchPerson[];
  tags: TrendingTag[];
  tookMs: number;
}

/* -------------------------------------------------------------------------- */
/*                                   Uploads                                  */
/* -------------------------------------------------------------------------- */

export interface UploadedFile {
  url: string;
  filename: string;
  contentType: string;
  size: number;
}

export interface UploadResponse {
  upload: UploadedFile;
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    details?: Array<{ path: string; message: string }>;
  };
}
