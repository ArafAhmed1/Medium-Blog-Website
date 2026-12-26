import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  changePasswordInput,
  type SessionInfo,
  type SessionListResponse,
} from "@inkwell/common";
import {
  KeyRound,
  LoaderCircle,
  LogOut,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../context/auth-context";
import { api, ApiError, errorMessage } from "../lib/api";
import { formatDate, timeAgo } from "../lib/format";
import { queryKeys } from "../lib/queries";
import { describeUserAgent } from "../lib/sessions";
import { ConfirmDialog } from "./ConfirmDialog";
import { buttonClass, inputClass, labelClass } from "./ui/buttonStyles";

interface PasswordErrors {
  currentPassword?: string;
  newPassword?: string;
  confirmPassword?: string;
  form?: string;
}

const EMPTY_PASSWORDS = { currentPassword: "", newPassword: "", confirmPassword: "" };

function isMobileDevice(session: SessionInfo): boolean {
  return /iPhone|iPad|iPod|Android|Mobile/i.test(session.userAgent ?? "");
}

/* -------------------------------------------------------------------------- */
/*                              Change password                               */
/* -------------------------------------------------------------------------- */

function PasswordCard() {
  const queryClient = useQueryClient();
  const [values, setValues] = useState(EMPTY_PASSWORDS);
  const [errors, setErrors] = useState<PasswordErrors>({});
  const [submitting, setSubmitting] = useState(false);

  const canSubmit =
    !submitting &&
    values.currentPassword.length > 0 &&
    values.newPassword.length > 0 &&
    values.confirmPassword.length > 0;

  function setField(field: keyof typeof EMPTY_PASSWORDS, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    if (errors[field] || errors.form) {
      setErrors((current) => ({ ...current, [field]: undefined, form: undefined }));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const nextErrors: PasswordErrors = {};
    const parsed = changePasswordInput.safeParse({
      currentPassword: values.currentPassword,
      newPassword: values.newPassword,
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === "currentPassword" && !nextErrors.currentPassword) {
          nextErrors.currentPassword = issue.message;
        }
        if (field === "newPassword" && !nextErrors.newPassword) {
          nextErrors.newPassword = issue.message;
        }
      }
    }
    if (!nextErrors.newPassword && values.confirmPassword !== values.newPassword) {
      nextErrors.confirmPassword = "Passwords don't match.";
    }
    if (!values.confirmPassword && !nextErrors.confirmPassword) {
      nextErrors.confirmPassword = "Re-enter your new password.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const result = await api<{ changed: boolean; revokedOtherSessions: number }>(
        "/auth/change-password",
        { method: "POST", body: parsed.data },
      );
      setValues(EMPTY_PASSWORDS);
      toast.success(
        result.revokedOtherSessions > 0
          ? `Password updated. Signed out ${result.revokedOtherSessions} other ${
              result.revokedOtherSessions === 1 ? "session" : "sessions"
            }.`
          : "Password updated.",
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === "INVALID_CURRENT_PASSWORD") {
          setErrors({ currentPassword: error.message });
          setSubmitting(false);
          return;
        }
        const fromDetails: PasswordErrors = {};
        for (const detail of error.details) {
          const field = detail.path.split(".")[0];
          if (field === "currentPassword" && !fromDetails.currentPassword) {
            fromDetails.currentPassword = detail.message;
          }
          if (field === "newPassword" && !fromDetails.newPassword) {
            fromDetails.newPassword = detail.message;
          }
        }
        if (Object.keys(fromDetails).length > 0) {
          setErrors(fromDetails);
          setSubmitting(false);
          return;
        }
      }
      setErrors({ form: errorMessage(error) });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="rounded-3xl border border-line bg-paper-light p-6 shadow-card sm:p-8">
      <div className="flex items-start gap-3.5 border-b border-line pb-6">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-paper-deep text-ink-soft">
          <KeyRound className="h-4.5 w-4.5" aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-serif text-2xl font-semibold tracking-[-0.02em] text-ink">
            Password
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            Use a strong password you don&apos;t reuse elsewhere. Changing it signs out every other
            device and keeps this session active.
          </p>
        </div>
      </div>

      <form onSubmit={(event) => void handleSubmit(event)} noValidate className="mt-6">
        {errors.form ? (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-relaxed text-red-800"
          >
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" aria-hidden="true" />
            <span>{errors.form}</span>
          </div>
        ) : null}

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="security-current-password" className={labelClass}>
              Current password
            </label>
            <input
              id="security-current-password"
              type="password"
              autoComplete="current-password"
              value={values.currentPassword}
              onChange={(event) => setField("currentPassword", event.target.value)}
              aria-invalid={Boolean(errors.currentPassword)}
              aria-describedby={errors.currentPassword ? "security-current-password-error" : undefined}
              className={`${inputClass} ${errors.currentPassword ? "border-accent/60" : ""}`}
            />
            {errors.currentPassword ? (
              <p
                id="security-current-password-error"
                role="alert"
                className="mt-1.5 text-xs font-medium text-accent-dark"
              >
                {errors.currentPassword}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="security-new-password" className={labelClass}>
              New password
            </label>
            <input
              id="security-new-password"
              type="password"
              autoComplete="new-password"
              value={values.newPassword}
              onChange={(event) => setField("newPassword", event.target.value)}
              aria-invalid={Boolean(errors.newPassword)}
              aria-describedby={
                errors.newPassword ? "security-new-password-error" : "security-new-password-hint"
              }
              className={`${inputClass} ${errors.newPassword ? "border-accent/60" : ""}`}
            />
            {errors.newPassword ? (
              <p
                id="security-new-password-error"
                role="alert"
                className="mt-1.5 text-xs font-medium text-accent-dark"
              >
                {errors.newPassword}
              </p>
            ) : (
              <p id="security-new-password-hint" className="mt-1.5 text-xs text-ink-muted">
                8–72 characters, different from your current password.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="security-confirm-password" className={labelClass}>
              Confirm new password
            </label>
            <input
              id="security-confirm-password"
              type="password"
              autoComplete="new-password"
              value={values.confirmPassword}
              onChange={(event) => setField("confirmPassword", event.target.value)}
              aria-invalid={Boolean(errors.confirmPassword)}
              aria-describedby={
                errors.confirmPassword ? "security-confirm-password-error" : undefined
              }
              className={`${inputClass} ${errors.confirmPassword ? "border-accent/60" : ""}`}
            />
            {errors.confirmPassword ? (
              <p
                id="security-confirm-password-error"
                role="alert"
                className="mt-1.5 text-xs font-medium text-accent-dark"
              >
                {errors.confirmPassword}
              </p>
            ) : null}
          </div>
        </div>

        <div className="mt-6 flex justify-end border-t border-line pt-6">
          <button type="submit" disabled={!canSubmit} className={buttonClass("primary", "md")}>
            {submitting ? (
              <>
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                Updating…
              </>
            ) : (
              <>
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                Update password
              </>
            )}
          </button>
        </div>
      </form>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*                              Active sessions                               */
/* -------------------------------------------------------------------------- */

function SessionRow({
  session,
  busy,
  onRevoke,
}: {
  session: SessionInfo;
  busy: boolean;
  onRevoke: (session: SessionInfo) => void;
}) {
  const DeviceIcon = isMobileDevice(session) ? Smartphone : Monitor;
  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-paper text-ink-soft">
          <DeviceIcon className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
            <span className="truncate">{describeUserAgent(session.userAgent)}</span>
            {session.current ? (
              <span className="inline-flex items-center rounded-full bg-moss-light px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] text-moss">
                This device
              </span>
            ) : null}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-ink-muted">
            Last active {timeAgo(session.lastSeenAt)} · Signed in{" "}
            {formatDate(session.createdAt, "long")}
          </p>
          {session.ip ? (
            <p className="mt-0.5 font-mono text-[11px] text-ink-muted">IP {session.ip}</p>
          ) : null}
        </div>
      </div>
      <button
        type="button"
        onClick={() => onRevoke(session)}
        disabled={busy}
        className={buttonClass("secondary", "sm", "shrink-0 self-start sm:self-center")}
      >
        {busy ? (
          <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        {session.current ? "Sign out" : "Revoke"}
      </button>
    </li>
  );
}

function SessionsCard() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { signOut } = useAuth();

  const sessionsQuery = useQuery({
    queryKey: queryKeys.sessions,
    queryFn: ({ signal }) => api<SessionListResponse>("/auth/sessions", { signal }),
    staleTime: 15_000,
  });

  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [confirmOthers, setConfirmOthers] = useState(false);
  const [revokingOthers, setRevokingOthers] = useState(false);

  const sessions = sessionsQuery.data?.data ?? [];
  const otherCount = sessions.filter((session) => !session.current).length;

  async function handleSignOutCurrent() {
    setRevokingId("current");
    try {
      await signOut();
      toast.success("Signed out. See you soon.");
      navigate("/");
    } catch (error) {
      toast.error(errorMessage(error));
      setRevokingId(null);
    }
  }

  async function handleRevoke(session: SessionInfo) {
    if (session.current) {
      await handleSignOutCurrent();
      return;
    }
    if (revokingId) return;
    setRevokingId(session.id);
    try {
      await api<void>(`/auth/sessions/${session.id}`, { method: "DELETE" });
      toast.success("Session signed out.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        toast.info("That session was already signed out.");
        void queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
      } else {
        toast.error(errorMessage(error));
      }
    } finally {
      setRevokingId(null);
    }
  }

  async function handleRevokeOthers() {
    if (revokingOthers) return;
    setRevokingOthers(true);
    try {
      const result = await api<{ revoked: number }>("/auth/sessions/revoke-others", {
        method: "POST",
      });
      toast.success(
        result.revoked > 0
          ? `Signed out ${result.revoked} other ${result.revoked === 1 ? "session" : "sessions"}.`
          : "No other sessions were active.",
      );
      setConfirmOthers(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setRevokingOthers(false);
    }
  }

  return (
    <section className="rounded-3xl border border-line bg-paper-light p-6 shadow-card sm:p-8">
      <div className="flex flex-col gap-4 border-b border-line pb-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-paper-deep text-ink-soft">
            <ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-serif text-2xl font-semibold tracking-[-0.02em] text-ink">
              Active sessions
            </h2>
            <p className="mt-1 max-w-lg text-sm leading-relaxed text-ink-soft">
              Every device signed in to your account. Revoke anything you don&apos;t recognize.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:pl-4">
          <button
            type="button"
            aria-label="Refresh sessions"
            title="Refresh sessions"
            onClick={() => void sessionsQuery.refetch()}
            disabled={sessionsQuery.isFetching}
            className={buttonClass("ghost", "icon-sm")}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${sessionsQuery.isFetching ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            onClick={() => setConfirmOthers(true)}
            disabled={otherCount === 0 || sessionsQuery.isPending}
            className={buttonClass("secondary", "sm")}
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Sign out other sessions
          </button>
        </div>
      </div>

      <div className="mt-6">
        {sessionsQuery.isPending ? (
          <div className="space-y-3 rounded-2xl border border-line bg-paper p-4">
            {[0, 1].map((index) => (
              <div key={index} className="flex items-center gap-3">
                <div className="skeleton h-10 w-10 shrink-0 rounded-2xl" />
                <div className="flex-1 space-y-2">
                  <div className="skeleton h-4 w-44 rounded-full" />
                  <div className="skeleton h-3 w-64 max-w-full rounded-full" />
                </div>
              </div>
            ))}
          </div>
        ) : sessionsQuery.isError ? (
          <div
            role="alert"
            className="flex flex-col items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between"
          >
            <span>{errorMessage(sessionsQuery.error)}</span>
            <button
              type="button"
              onClick={() => void sessionsQuery.refetch()}
              className="text-xs font-semibold underline underline-offset-2"
            >
              Try again
            </button>
          </div>
        ) : sessions.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line-strong bg-paper/60 px-4 py-6 text-center text-sm text-ink-muted">
            No active sessions were found.
          </p>
        ) : (
          <ul className="divide-y divide-line rounded-2xl border border-line bg-paper">
            {sessions.map((session) => (
              <SessionRow
                key={session.id}
                session={session}
                busy={session.current ? revokingId === "current" : revokingId === session.id}
                onRevoke={(selected) => void handleRevoke(selected)}
              />
            ))}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={confirmOthers}
        title="Sign out other devices?"
        description={`This signs out ${otherCount} other active ${
          otherCount === 1 ? "session" : "sessions"
        }. Your current session stays signed in on this device.`}
        confirmLabel="Sign out others"
        loading={revokingOthers}
        tone="danger"
        onConfirm={() => void handleRevokeOthers()}
        onCancel={() => setConfirmOthers(false)}
      />
    </section>
  );
}

/** Security section for the settings page: password + active sessions. */
export function SecuritySettings() {
  return (
    <div className="space-y-6">
      <PasswordCard />
      <SessionsCard />
    </div>
  );
}
