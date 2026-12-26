export const MAX_IMAGE_UPLOAD_BYTES = 2 * 1024 * 1024;

export const ACCEPTED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;

export const IMAGE_ACCEPT_ATTRIBUTE = ACCEPTED_IMAGE_TYPES.join(",");

/**
 * Client-side pre-flight check for image uploads. The API re-validates the
 * real bytes (magic numbers, size) — this only saves a doomed round-trip and
 * gives instant feedback.
 */
export function validateImageFile(file: Pick<File, "name" | "size" | "type">): string | null {
  if (file.size === 0) return "That file is empty.";
  if (file.size > MAX_IMAGE_UPLOAD_BYTES) return "Images must be 2 MB or smaller.";
  if (file.type && !(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return "Upload a PNG, JPEG, WebP, or GIF image.";
  }
  return null;
}
