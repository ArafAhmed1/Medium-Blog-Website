import { useCallback, useMemo, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SessionUser } from "@inkwell/common";
import { api, ApiError } from "../lib/api";
import { AUTH_QUERY_KEY, AuthContext, type AuthContextValue } from "./auth-context";

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const meQuery = useQuery({
    queryKey: AUTH_QUERY_KEY,
    queryFn: async (): Promise<SessionUser | null> => {
      try {
        const response = await api<{ user: SessionUser }>("/auth/me");
        return response.user;
      } catch (error) {
        // A missing/expired session is a normal state, not a failure to retry.
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 2 * 60_000,
    retry: false,
  });

  const signOut = useCallback(async () => {
    await api<void>("/auth/signout", { method: "POST" });
    queryClient.removeQueries({
      predicate: (query) => query.queryKey[0] !== "auth",
    });
    queryClient.setQueryData(AUTH_QUERY_KEY, null);
  }, [queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: meQuery.data ?? null,
      isLoading: meQuery.isLoading,
      isAuthenticated: Boolean(meQuery.data),
      signOut,
    }),
    [meQuery.data, meQuery.isLoading, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
