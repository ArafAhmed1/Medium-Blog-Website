import type { ReactElement } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { safeNextPath } from "../lib/navigation";
import { useAuth } from "../context/auth-context";
import { PageLoader } from "./FeedStates";

/** Wraps routes that require a session and preserves the intended destination. */
export function RequireAuth({ children }: { children: ReactElement }) {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) return <PageLoader label="Checking your session…" />;

  if (!user) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/signin?next=${next}`} replace />;
  }

  return children;
}

/** Keeps signed-in users away from sign-in / sign-up screens. */
export function GuestOnly({ children }: { children: ReactElement }) {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) return <PageLoader label="Checking your session…" />;
  if (user) {
    return <Navigate to={safeNextPath(location.search)} replace />;
  }

  return children;
}
