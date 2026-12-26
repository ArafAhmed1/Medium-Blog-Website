import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { signinInput, signupInput, type SessionUser } from "@inkwell/common";
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
  Sparkles,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { AUTH_QUERY_KEY } from "../context/auth-context";
import { api, ApiError, errorMessage } from "../lib/api";
import { usePageTitle } from "../hooks/usePageTitle";
import { Logo } from "../components/Logo";
import { safeNextPath } from "../lib/navigation";
import { buttonClass, inputClass, labelClass } from "../components/ui/buttonStyles";

type AuthMode = "signin" | "signup";
type FieldName = "name" | "username" | "email" | "password";
type FieldErrors = Partial<Record<FieldName, string>>;
type FieldValues = Record<FieldName, string>;

const FIELD_NAMES: FieldName[] = ["name", "username", "email", "password"];

const DEMO_CREDENTIALS = { email: "maya@inkwell.dev", password: "password123" };

const EMPTY_VALUES: FieldValues = { name: "", username: "", email: "", password: "" };

const copy: Record<
  AuthMode,
  { eyebrow: string; title: string; description: string; submit: string; submitting: string }
> = {
  signin: {
    eyebrow: "Welcome back",
    title: "Pick up where you left off.",
    description:
      "Sign in to keep writing, revisit your reading list, and join the conversation.",
    submit: "Sign in",
    submitting: "Signing in…",
  },
  signup: {
    eyebrow: "Join the journal",
    title: "Your blank page is waiting.",
    description:
      "Create a free account to publish essays, follow writers you admire, and save stories for later.",
    submit: "Create account",
    submitting: "Creating account…",
  },
};

function validate(mode: AuthMode, values: FieldValues): FieldErrors {
  const schema = mode === "signin" ? signinInput : signupInput;
  const payload =
    mode === "signin"
      ? { email: values.email, password: values.password }
      : {
          name: values.name,
          username: values.username,
          email: values.email,
          password: values.password,
        };
  const result = schema.safeParse(payload);
  if (result.success) return {};
  const errors: FieldErrors = {};
  for (const issue of result.error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && FIELD_NAMES.includes(key as FieldName)) {
      const field = key as FieldName;
      if (!errors[field]) errors[field] = issue.message;
    }
  }
  return errors;
}

function AuthAside() {
  return (
    <aside className="paper-grain relative sticky top-0 hidden h-screen flex-col justify-between overflow-hidden bg-ink p-12 text-paper lg:flex xl:p-16">
      <div
        className="pointer-events-none absolute -right-24 top-24 h-72 w-72 rounded-full border border-paper/10"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -right-10 top-40 h-48 w-48 rounded-full bg-accent/30 blur-3xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-24 -left-16 h-72 w-72 rounded-full bg-moss/60 blur-3xl"
        aria-hidden="true"
      />

      <div className="relative">
        <Logo tone="dark" />
      </div>

      <div className="relative max-w-md">
        <span className="eyebrow text-accent">The Inkwell Journal</span>
        <p className="mt-5 font-serif text-[38px] font-medium italic leading-[1.12] tracking-[-0.025em] text-paper xl:text-[44px]">
          “Writing is the art of paying attention — and then having the nerve to press publish.”
        </p>
        <ul className="mt-10 space-y-3.5 text-sm text-paper/65">
          {[
            "Draft in a calm Markdown editor with live preview",
            "Publish essays on software, design, product, and craft",
            "Follow writers and build a quieter reading feed",
          ].map((line) => (
            <li key={line} className="flex items-start gap-3">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
              {line}
            </li>
          ))}
        </ul>
      </div>

      <div className="relative flex items-center justify-between border-t border-paper/10 pt-6 text-xs text-paper/40">
        <span>© {new Date().getFullYear()} Inkwell</span>
        <span className="font-mono text-[11px] tracking-wide">Express · Prisma · React</span>
      </div>
    </aside>
  );
}

interface FormFieldProps {
  id: string;
  label: string;
  icon: ReactNode;
  error?: string;
  hint?: string;
  children: ReactNode;
}

function FormField({ id, label, icon, error, hint, children }: FormFieldProps) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <div className="relative">
        <span
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-muted"
          aria-hidden="true"
        >
          {icon}
        </span>
        {children}
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-xs font-medium text-accent-dark">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function AuthForm({ mode }: { mode: AuthMode }) {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const queryClient = useQueryClient();

  const [values, setValues] = useState<FieldValues>(EMPTY_VALUES);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const pageCopy = copy[mode];
  usePageTitle(mode === "signin" ? "Sign in" : "Create account");

  const nextValue = new URLSearchParams(search).get("next");
  const switchSearch =
    nextValue && safeNextPath(search) === nextValue && nextValue !== "/"
      ? `?next=${encodeURIComponent(nextValue)}`
      : "";
  const switchHref = mode === "signin" ? `/signup${switchSearch}` : `/signin${switchSearch}`;

  function setField(field: FieldName, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    if (errors[field]) {
      setErrors((current) => ({ ...current, [field]: undefined }));
    }
    if (formError) setFormError(null);
  }

  function applyServerError(error: unknown) {
    if (error instanceof ApiError) {
      if (error.code === "EMAIL_TAKEN") {
        setErrors({ email: error.message });
        return;
      }
      if (error.code === "USERNAME_TAKEN") {
        setErrors({ username: error.message });
        return;
      }
      const details: FieldErrors = {};
      for (const detail of error.details) {
        const key = detail.path.split(".")[0] as FieldName | undefined;
        if (key && FIELD_NAMES.includes(key) && !details[key]) {
          details[key] = detail.message;
        }
      }
      if (Object.keys(details).length > 0) {
        setErrors(details);
        return;
      }
    }
    setFormError(errorMessage(error));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const nextErrors = validate(mode, values);
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setFormError(null);
      return;
    }

    setErrors({});
    setFormError(null);
    setSubmitting(true);
    try {
      const body =
        mode === "signin"
          ? { email: values.email, password: values.password }
          : {
              name: values.name,
              username: values.username,
              email: values.email,
              password: values.password,
            };
      const response = await api<{ user: SessionUser }>(
        mode === "signin" ? "/auth/signin" : "/auth/signup",
        { method: "POST", body },
      );

      queryClient.setQueryData(AUTH_QUERY_KEY, response.user);
      void queryClient.invalidateQueries({
        predicate: (query) => query.queryKey[0] !== "auth",
      });

      const firstName = response.user.name.split(" ")[0] || "writer";
      toast.success(
        mode === "signin"
          ? `Welcome back, ${firstName}.`
          : `Welcome to Inkwell, ${firstName}. Your desk is ready.`,
      );
      navigate(safeNextPath(search), { replace: true });
    } catch (error) {
      applyServerError(error);
    } finally {
      setSubmitting(false);
    }
  }

  function fillDemoAccount() {
    setValues((current) => ({ ...current, ...DEMO_CREDENTIALS }));
    setErrors({});
    setFormError(null);
  }

  const borderFor = (field: FieldName) => (errors[field] ? "border-accent/60" : "");

  return (
    <div className="grid min-h-screen bg-paper lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
      <AuthAside />

      <main className="flex min-w-0 flex-col px-5 py-7 sm:px-10 lg:px-14 xl:px-20">
        <div className="flex items-center justify-between">
          <Logo className="lg:hidden" />
          <Link
            to="/"
            className="ml-auto inline-flex items-center gap-1.5 rounded-full px-2.5 py-2 text-[13px] font-semibold text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to the journal
          </Link>
        </div>

        <div className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center py-10 lg:py-12">
          <div key={pathname} className="rise">
            <span className="eyebrow text-accent-dark">{pageCopy.eyebrow}</span>
            <h1 className="mt-3 text-balance font-serif text-[38px] font-medium leading-[1.05] tracking-[-0.035em] text-ink sm:text-[46px]">
              {pageCopy.title}
            </h1>
            <p className="mt-4 text-[15px] leading-relaxed text-ink-soft">
              {pageCopy.description}
            </p>
          </div>

          <form onSubmit={(event) => void handleSubmit(event)} noValidate className="mt-8">
            {formError ? (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-relaxed text-red-800"
              >
                <span
                  className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-500"
                  aria-hidden="true"
                />
                <span>{formError}</span>
              </div>
            ) : null}

            <div className="space-y-4">
              {mode === "signup" ? (
                <>
                  <FormField
                    id="name"
                    label="Full name"
                    icon={<UserRound className="h-4 w-4" />}
                    error={errors.name}
                  >
                    <input
                      id="name"
                      name="name"
                      type="text"
                      autoComplete="name"
                      autoFocus
                      value={values.name}
                      onChange={(event) => setField("name", event.target.value)}
                      placeholder="Maya Chen"
                      maxLength={60}
                      aria-invalid={Boolean(errors.name)}
                      aria-describedby={errors.name ? "name-error" : undefined}
                      className={`${inputClass} pl-10 ${borderFor("name")}`}
                    />
                  </FormField>

                  <FormField
                    id="username"
                    label="Username"
                    icon={<AtSign className="h-4 w-4" />}
                    error={errors.username}
                    hint="3–24 characters. Lowercase letters, numbers, or underscores."
                  >
                    <input
                      id="username"
                      name="username"
                      type="text"
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={values.username}
                      onChange={(event) => setField("username", event.target.value)}
                      placeholder="maya_chen"
                      maxLength={24}
                      aria-invalid={Boolean(errors.username)}
                      aria-describedby={errors.username ? "username-error" : "username-hint"}
                      className={`${inputClass} pl-10 ${borderFor("username")}`}
                    />
                  </FormField>
                </>
              ) : null}

              <FormField
                id="email"
                label="Email"
                icon={<Mail className="h-4 w-4" />}
                error={errors.email}
              >
                <input
                  id="email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoFocus={mode === "signin"}
                  value={values.email}
                  onChange={(event) => setField("email", event.target.value)}
                  placeholder="you@example.com"
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={errors.email ? "email-error" : undefined}
                  className={`${inputClass} pl-10 ${borderFor("email")}`}
                />
              </FormField>

              <FormField
                id="password"
                label="Password"
                icon={<LockKeyhole className="h-4 w-4" />}
                error={errors.password}
                hint={mode === "signup" ? "At least 8 characters." : undefined}
              >
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                  value={values.password}
                  onChange={(event) => setField("password", event.target.value)}
                  placeholder={mode === "signup" ? "Create a password" : "Your password"}
                  maxLength={72}
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={
                    errors.password
                      ? "password-error"
                      : mode === "signup"
                        ? "password-hint"
                        : undefined
                  }
                  className={`${inputClass} pl-10 pr-12 ${borderFor("password")}`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute right-2 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-paper-deep hover:text-ink"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </FormField>
            </div>

            {mode === "signin" ? (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-line-strong bg-paper-light px-4 py-3">
                <div className="flex items-start gap-2.5">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                  <div className="text-xs leading-relaxed text-ink-soft">
                    <p className="font-semibold text-ink">Just exploring?</p>
                    <p>Use the seeded demo writer, Maya Chen.</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={fillDemoAccount}
                  className={buttonClass("secondary", "sm")}
                >
                  Fill demo account
                </button>
              </div>
            ) : (
              <p className="mt-5 text-xs leading-relaxed text-ink-muted">
                By creating an account you agree to keep Inkwell a thoughtful, generous place to
                read and write.
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className={buttonClass("primary", "lg", "mt-6 w-full")}
            >
              {submitting ? (
                <>
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                  {pageCopy.submitting}
                </>
              ) : (
                <>
                  {pageCopy.submit}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          <p className="mt-7 text-center text-sm text-ink-soft">
            {mode === "signin" ? "New to Inkwell?" : "Already have an account?"}{" "}
            <Link
              to={switchHref}
              className="font-semibold text-accent-dark underline decoration-accent/30 underline-offset-4 transition-colors hover:text-accent hover:decoration-accent"
            >
              {mode === "signin" ? "Create an account" : "Sign in instead"}
            </Link>
          </p>
        </div>

        <p className="mx-auto w-full max-w-[440px] text-center text-[11px] text-ink-muted lg:text-left">
          Sessions are kept in a secure, HTTP-only cookie — never in local storage.
        </p>
      </main>
    </div>
  );
}

export function SignInPage() {
  return <AuthForm mode="signin" />;
}

export function SignUpPage() {
  return <AuthForm mode="signup" />;
}
