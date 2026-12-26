/**
 * Safely resolves a post-login redirect from a `?next=` query string.
 * Only same-origin absolute paths are allowed, blocking open-redirect attempts.
 */
export function safeNextPath(search: string): string {
  const requested = new URLSearchParams(search).get("next");
  if (requested && requested.startsWith("/") && !requested.startsWith("//")) return requested;
  return "/";
}
