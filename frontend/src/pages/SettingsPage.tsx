import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { updateProfileInput, type SessionUser } from "@inkwell/common";
import {
  ArrowUpRight,
  AtSign,
  Check,
  ImageIcon,
  LoaderCircle,
  LogOut,
  Mail,
  RotateCcw,
  Save,
  Upload,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { AUTH_QUERY_KEY, useAuth } from "../context/auth-context";
import { api, ApiError, errorMessage, uploadImage } from "../lib/api";
import { formatDate } from "../lib/format";
import { IMAGE_ACCEPT_ATTRIBUTE, validateImageFile } from "../lib/uploads";
import { usePageTitle } from "../hooks/usePageTitle";
import { Avatar } from "../components/ui/Avatar";
import { buttonClass, inputClass, labelClass } from "../components/ui/buttonStyles";
import { SecuritySettings } from "../components/SecuritySettings";

type FieldName = "name" | "username" | "bio" | "avatarUrl";
type FieldErrors = Partial<Record<FieldName, string>>;

const FIELD_NAMES: FieldName[] = ["name", "username", "bio", "avatarUrl"];

interface FormValues {
  name: string;
  username: string;
  bio: string;
  avatarUrl: string;
}

function valuesFromUser(user: SessionUser): FormValues {
  return {
    name: user.name,
    username: user.username,
    bio: user.bio ?? "",
    avatarUrl: user.avatarUrl ?? "",
  };
}

export function SettingsPage() {
  usePageTitle("Settings");
  const { user } = useAuth();
  if (!user) return null;
  return <SettingsForm key={user.id} user={user} />;
}

function SettingsForm({ user }: { user: SessionUser }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { signOut } = useAuth();

  const [values, setValues] = useState<FormValues>(() => valuesFromUser(user));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const trimmed: FormValues = {
    name: values.name.trim(),
    username: values.username.trim().toLowerCase(),
    bio: values.bio.trim(),
    avatarUrl: values.avatarUrl.trim(),
  };
  const dirty =
    trimmed.name !== user.name ||
    trimmed.username !== user.username ||
    trimmed.bio !== (user.bio ?? "") ||
    trimmed.avatarUrl !== (user.avatarUrl ?? "");

  useEffect(() => {
    if (!dirty) return;
    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  function setField(field: FieldName, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    if (errors[field]) {
      setErrors((current) => ({ ...current, [field]: undefined }));
    }
    if (formError) setFormError(null);
  }

  function resetForm() {
    setValues(valuesFromUser(user));
    setErrors({});
    setFormError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !dirty) return;
    setFormError(null);

    const parsed = updateProfileInput.safeParse({
      name: trimmed.name,
      username: trimmed.username,
      bio: trimmed.bio,
      avatarUrl: trimmed.avatarUrl,
    });

    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (typeof key === "string" && FIELD_NAMES.includes(key as FieldName)) {
          const field = key as FieldName;
          if (!nextErrors[field]) nextErrors[field] = issue.message;
        }
      }
      setErrors(nextErrors);
      setFormError(
        Object.keys(nextErrors).length > 0 ? null : (parsed.error.issues[0]?.message ?? null),
      );
      return;
    }

    setErrors({});
    setSaving(true);
    try {
      const response = await api<{ user: SessionUser }>("/users/me", {
        method: "PATCH",
        body: parsed.data,
      });
      const updated = response.user;
      const usernameChanged = updated.username !== user.username;

      queryClient.setQueryData(AUTH_QUERY_KEY, updated);
      void queryClient.invalidateQueries({
        predicate: (query) => query.queryKey[0] !== "auth",
      });

      setValues(valuesFromUser(updated));
      toast.success(
        usernameChanged
          ? `Profile updated. You're now @${updated.username}.`
          : "Profile updated.",
      );
      if (usernameChanged) navigate("/settings", { replace: true });
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === "USERNAME_TAKEN") {
          setErrors({ username: error.message });
          setSaving(false);
          return;
        }
        const nextErrors: FieldErrors = {};
        for (const detail of error.details) {
          const key = detail.path.split(".")[0] as FieldName | undefined;
          if (key && FIELD_NAMES.includes(key) && !nextErrors[key]) {
            nextErrors[key] = detail.message;
          }
        }
        if (Object.keys(nextErrors).length > 0) {
          setErrors(nextErrors);
          setSaving(false);
          return;
        }
      }
      setFormError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function handleAvatarFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Reset the input so picking the same file again still triggers `change`.
    event.target.value = "";
    if (!file || uploadingAvatar) return;

    const problem = validateImageFile(file);
    if (problem) {
      toast.error(problem);
      return;
    }

    setUploadingAvatar(true);
    try {
      const uploaded = await uploadImage(file);
      setField("avatarUrl", uploaded.url);
      toast.success("Image uploaded. Save changes to update your avatar.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
      toast.success("Signed out. See you soon.");
      navigate("/");
    } catch (error) {
      toast.error(errorMessage(error));
      setSigningOut(false);
    }
  }

  return (
    <>
      <section className="border-b border-line bg-paper-light/50">
        <div className="container-ink py-10 lg:py-12">
          <span className="eyebrow text-accent-dark">Account settings</span>
          <h1 className="mt-2 font-serif text-[40px] font-medium leading-[1.02] tracking-[-0.035em] text-ink sm:text-[48px]">
            Make it yours.
          </h1>
          <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-ink-soft">
            Update how you appear to readers across Inkwell. Changes go live as soon as you save.
          </p>
        </div>
      </section>

      <section className="container-ink py-10 lg:py-12">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-12">
          <div className="min-w-0 space-y-6">
            <form
              onSubmit={(event) => void handleSubmit(event)}
              noValidate
              className="rounded-3xl border border-line bg-paper-light p-6 shadow-card sm:p-8"
            >
              <div className="border-b border-line pb-6">
                <h2 className="font-serif text-2xl font-semibold tracking-[-0.02em] text-ink">
                  Public profile
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
                  This is what readers see on your stories and profile page.
                </p>

                <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center">
                  <Avatar
                    name={values.name.trim() || user.name}
                    src={values.avatarUrl.trim() || null}
                    size="xl"
                    className="shadow-card ring-4 ring-paper"
                  />
                  <div className="min-w-0">
                    <p className="font-serif text-2xl font-semibold leading-tight tracking-[-0.02em] text-ink">
                      {values.name.trim() || "Your name"}
                    </p>
                    <p className="mt-0.5 text-sm text-ink-muted">
                      @{values.username.trim().toLowerCase() || user.username}
                    </p>
                    <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-soft">
                      {values.bio.trim() || "Your bio will appear here."}
                    </p>
                  </div>
                  <div className="sm:ml-auto sm:shrink-0">
                    <input
                      ref={avatarInputRef}
                      type="file"
                      accept={IMAGE_ACCEPT_ATTRIBUTE}
                      className="sr-only"
                      tabIndex={-1}
                      aria-label="Upload avatar image"
                      onChange={(event) => void handleAvatarFile(event)}
                    />
                    <button
                      type="button"
                      onClick={() => avatarInputRef.current?.click()}
                      disabled={uploadingAvatar}
                      className={buttonClass("secondary", "sm")}
                    >
                      {uploadingAvatar ? (
                        <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {uploadingAvatar ? "Uploading…" : "Upload image"}
                    </button>
                  </div>
                </div>
              </div>

              {formError ? (
                <div
                  role="alert"
                  className="mt-6 flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-relaxed text-red-800"
                >
                  <span
                    className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-500"
                    aria-hidden="true"
                  />
                  <span>{formError}</span>
                </div>
              ) : null}

              <div className="mt-6 space-y-5">
                <div className="grid gap-5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="settings-name" className={labelClass}>
                      Full name
                    </label>
                    <div className="relative">
                      <UserRound
                        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
                        aria-hidden="true"
                      />
                      <input
                        id="settings-name"
                        type="text"
                        autoComplete="name"
                        value={values.name}
                        onChange={(event) => setField("name", event.target.value)}
                        maxLength={60}
                        placeholder="Maya Chen"
                        aria-invalid={Boolean(errors.name)}
                        aria-describedby={errors.name ? "settings-name-error" : undefined}
                        className={`${inputClass} pl-10 ${errors.name ? "border-accent/60" : ""}`}
                      />
                    </div>
                    {errors.name ? (
                      <p
                        id="settings-name-error"
                        role="alert"
                        className="mt-1.5 text-xs font-medium text-accent-dark"
                      >
                        {errors.name}
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <label htmlFor="settings-username" className={labelClass}>
                      Username
                    </label>
                    <div className="relative">
                      <AtSign
                        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
                        aria-hidden="true"
                      />
                      <input
                        id="settings-username"
                        type="text"
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        value={values.username}
                        onChange={(event) => setField("username", event.target.value)}
                        maxLength={24}
                        placeholder="maya_chen"
                        aria-invalid={Boolean(errors.username)}
                        aria-describedby={
                          errors.username ? "settings-username-error" : "settings-username-hint"
                        }
                        className={`${inputClass} pl-10 ${errors.username ? "border-accent/60" : ""}`}
                      />
                    </div>
                    {errors.username ? (
                      <p
                        id="settings-username-error"
                        role="alert"
                        className="mt-1.5 text-xs font-medium text-accent-dark"
                      >
                        {errors.username}
                      </p>
                    ) : (
                      <p id="settings-username-hint" className="mt-1.5 text-xs text-ink-muted">
                        3–24 characters: lowercase letters, numbers, or underscores. Changing this
                        changes your profile link.
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <div className="flex items-baseline justify-between">
                    <label htmlFor="settings-bio" className={labelClass}>
                      Bio
                    </label>
                    <span className="text-[11px] tabular-nums text-ink-muted">
                      {values.bio.length}/280
                    </span>
                  </div>
                  <textarea
                    id="settings-bio"
                    value={values.bio}
                    onChange={(event) => setField("bio", event.target.value)}
                    rows={3}
                    maxLength={280}
                    placeholder="A sentence or two about what you write about and what you're building."
                    aria-invalid={Boolean(errors.bio)}
                    aria-describedby={errors.bio ? "settings-bio-error" : "settings-bio-hint"}
                    className={`${inputClass} resize-none leading-relaxed ${
                      errors.bio ? "border-accent/60" : ""
                    }`}
                  />
                  {errors.bio ? (
                    <p
                      id="settings-bio-error"
                      role="alert"
                      className="mt-1.5 text-xs font-medium text-accent-dark"
                    >
                      {errors.bio}
                    </p>
                  ) : (
                    <p id="settings-bio-hint" className="mt-1.5 text-xs text-ink-muted">
                      Shown on your profile and at the end of every story you publish.
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="settings-avatar" className={labelClass}>
                    Avatar image URL
                  </label>
                  <div className="relative">
                    <ImageIcon
                      className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
                      aria-hidden="true"
                    />
                    <input
                      id="settings-avatar"
                      type="url"
                      inputMode="url"
                      spellCheck={false}
                      value={values.avatarUrl}
                      onChange={(event) => setField("avatarUrl", event.target.value)}
                      placeholder="https://images.unsplash.com/…"
                      aria-invalid={Boolean(errors.avatarUrl)}
                      aria-describedby={
                        errors.avatarUrl ? "settings-avatar-error" : "settings-avatar-hint"
                      }
                      className={`${inputClass} pl-10 ${errors.avatarUrl ? "border-accent/60" : ""}`}
                    />
                  </div>
                  {errors.avatarUrl ? (
                    <p
                      id="settings-avatar-error"
                      role="alert"
                      className="mt-1.5 text-xs font-medium text-accent-dark"
                    >
                      {errors.avatarUrl}
                    </p>
                  ) : (
                    <p id="settings-avatar-hint" className="mt-1.5 text-xs text-ink-muted">
                      Optional. Leave blank to use your initials on a generated background. If an
                      image fails to load, we fall back to initials automatically.
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-8 flex flex-col-reverse gap-3 border-t border-line pt-6 sm:flex-row sm:items-center sm:justify-between">
                <p className="flex items-center gap-1.5 text-xs font-medium text-ink-muted" aria-live="polite">
                  {dirty ? (
                    <>
                      <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden="true" />
                      You have unsaved changes
                    </>
                  ) : (
                    <>
                      <Check className="h-3.5 w-3.5 text-moss" aria-hidden="true" />
                      Everything is saved
                    </>
                  )}
                </p>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={resetForm}
                    disabled={!dirty || saving}
                    className={buttonClass("ghost", "md")}
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    Reset
                  </button>
                  <button
                    type="submit"
                    disabled={!dirty || saving}
                    className={buttonClass("primary", "md")}
                  >
                    {saving ? (
                      <>
                        <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Saving…
                      </>
                    ) : (
                      <>
                        <Save className="h-4 w-4" aria-hidden="true" />
                        Save changes
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>

            <SecuritySettings />
          </div>

          <aside className="space-y-5 lg:sticky lg:top-24 lg:self-start">
            <section className="rounded-3xl border border-line bg-paper-light p-6 shadow-card">
              <h2 className="font-serif text-xl font-semibold tracking-[-0.015em] text-ink">
                Account
              </h2>
              <div className="mt-5">
                <label htmlFor="settings-email" className={labelClass}>
                  Email address
                </label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
                    aria-hidden="true"
                  />
                  <input
                    id="settings-email"
                    type="email"
                    value={user.email}
                    readOnly
                    disabled
                    className={`${inputClass} pl-10 disabled:opacity-70`}
                  />
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                  You sign in with this address. Changing it isn&apos;t available yet.
                </p>
              </div>

              <dl className="mt-5 space-y-2 border-t border-line pt-4 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-muted">Member since</dt>
                  <dd className="font-medium text-ink">{formatDate(user.createdAt, "long")}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-muted">Handle</dt>
                  <dd className="font-medium text-ink">@{user.username}</dd>
                </div>
              </dl>

              <Link
                to={`/profile/${user.username}`}
                className={buttonClass("secondary", "sm", "mt-5 w-full")}
              >
                View public profile
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </section>

            <section className="rounded-3xl border border-line bg-paper-light p-6 shadow-card">
              <h2 className="font-serif text-xl font-semibold tracking-[-0.015em] text-ink">
                Session
              </h2>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-soft">
                Signed in as <span className="font-semibold text-ink">{user.name}</span>. Your
                session lives in a secure, HTTP-only cookie on this device.
              </p>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={signingOut}
                className={buttonClass("secondary", "sm", "mt-4 w-full")}
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                {signingOut ? "Signing out…" : "Sign out"}
              </button>
            </section>
          </aside>
        </div>
      </section>
    </>
  );
}
