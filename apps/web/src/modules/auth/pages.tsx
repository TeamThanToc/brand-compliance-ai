// Owner: M6 (Ownership.md). SCR-01 Sign in, SCR-02 Accept invitation, SCR-03 Reset password
// (FR-AUTH-01, 03, 04). Invitation-only: there is no sign-up.
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Eye, EyeOff, LogIn, UserRound } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import { z } from "zod";
import { useResetSession, useSessionQuery } from "../../app/session";
import { RoleChips } from "../../components/badges";
import { Wordmark } from "../../components/brand";
import { ErrorBanner, useToast } from "../../components/feedback";
import { Button, Field, Input, LoadingBlock, Notice } from "../../components/ui";
import { api, MOCK_MODE } from "../../data/client";
import { toApiError } from "../../data/errors";
import { demo } from "../../data/mock";
import { NOTICES } from "../../lib/copy";
import { safeNextPath } from "../../lib/next-path";
import { sgtDateTime } from "../../lib/format";
import { PASSWORD_HINT, passwordSchema } from "./password";

const AUTH_STEPS = [
  "A Maker uploads the artwork with its record and claims.",
  "AI scores foreign logos, brand rules and MAS FSG-03, citing the rule and the evidence.",
  "A Checker decides; an Admin releases a locked, hashed manifest.",
];

/** Frame of the public pages (SCR-01..03): forest panel with the product story, form on paper (ADR-061). */
function AuthCard({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <aside className="hero-panel relative hidden flex-col justify-between overflow-hidden px-12 py-10 lg:sticky lg:top-0 lg:flex lg:h-screen">
        <Wordmark tone="light" />
        <div className="max-w-xl">
          <p className="eyebrow text-hero-accent">Marketing compliance · Singapore</p>
          <p className="mt-4 text-[44px] leading-[48px] font-medium tracking-[-0.025em]">
            Every asset checked. <span className="text-hero-accent">Every decision</span> made by a person.
          </p>
          <ol className="mt-10 flex flex-col gap-4">
            {AUTH_STEPS.map((s, i) => (
              <li key={s} className="flex items-start gap-3 text-[15px] leading-6 text-hero-text/80">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-hero-text text-xs font-semibold text-hero">{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
        </div>
        <p className="text-xs text-hero-text/60">Fictional demo data only · Nera Finance is a sample brand.</p>
      </aside>
      <div className="flex flex-col items-center justify-center px-4 py-10">
        <div className="mb-8 lg:hidden">
          <Wordmark />
        </div>
        <main className="card-elevated w-full max-w-md rounded-xl border border-line bg-surface p-8">
          <h1>{title}</h1>
          {subtitle && <div className="mt-1.5 text-muted">{subtitle}</div>}
          <div className="mt-6">{children}</div>
        </main>
      </div>
    </div>
  );
}

function PasswordInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <div className="flex gap-2">
      <Input type={show ? "text" : "password"} {...props} />
      <Button variant="secondary" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow((x) => !x)} icon={show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />} />
    </div>
  );
}

// ------------------------------------------------------------------ SCR-01

const signInSchema = z.object({ email: z.string().email("Enter a valid email address."), password: z.string().min(1, "Enter your password.") });

export function SignInPage() {
  const session = useSessionQuery();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const resetSession = useResetSession();
  const next = safeNextPath(params.get("next"));
  const form = useForm<z.infer<typeof signInSchema>>({ resolver: zodResolver(signInSchema), defaultValues: { email: "", password: "" } });
  const signIn = useMutation({
    mutationFn: (v: z.infer<typeof signInSchema>) => api.signIn(v),
    onSuccess: (s) => {
      resetSession(s);
      void navigate(next, { replace: true });
    },
  });
  const persona = useMutation({
    mutationFn: (userId: string) => demo.signInAs(userId),
    onSuccess: (s) => {
      resetSession(s);
      void navigate(next, { replace: true });
    },
  });

  useEffect(() => form.setFocus("email"), [form]);
  if (session.data) return <Navigate to={next} replace />;
  const err = signIn.error ? toApiError(signIn.error) : null;

  return (
    <AuthCard title="Sign in" subtitle="Invitation-only workspace. No self-registration.">
      <form className="flex flex-col gap-4" noValidate onSubmit={form.handleSubmit((v) => signIn.mutate(v))}>
        {err &&
          (err.code === "VALIDATION_FAILED" || err.code === "RATE_LIMITED" || err.code === "FORBIDDEN" ? (
            <Notice tone="fail" role="alert">
              {err.message}
            </Notice>
          ) : (
            <ErrorBanner error={err} />
          ))}
        <Field label="Email" htmlFor="email" error={form.formState.errors.email?.message}>
          <Input id="email" type="email" autoComplete="username" aria-invalid={Boolean(form.formState.errors.email)} {...form.register("email")} />
        </Field>
        <Field label="Password" htmlFor="password" error={form.formState.errors.password?.message}>
          <PasswordInput id="password" autoComplete="current-password" aria-invalid={Boolean(form.formState.errors.password)} {...form.register("password")} />
        </Field>
        <Button type="submit" variant="primary" loading={signIn.isPending} icon={<LogIn className="size-4" aria-hidden />}>
          {signIn.isPending ? "Signing in..." : "Sign in"}
        </Button>
        <p className="text-sm text-muted">Need a password reset? Contact your org admin.</p>
      </form>

      {MOCK_MODE && (
        <div className="mt-6 border-t border-matte pt-4">
          <p className="text-xs font-semibold tracking-wide text-faint uppercase">Prototype: sign in as a demo persona</p>
          <ul className="mt-2 grid gap-1.5">
            {demo.personas().map((p) => (
              <li key={p.userId}>
                <button
                  type="button"
                  disabled={persona.isPending}
                  onClick={() => persona.mutate(p.userId)}
                  className="flex w-full items-start gap-2 rounded-md border border-line px-3 py-2 text-left hover:bg-subtle disabled:opacity-60"
                >
                  <UserRound className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
                  <span>
                    <span className="block text-sm font-medium">{p.name}</span>
                    <span className="block text-xs text-muted">{p.summary}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">
            Or type a fixture email (for example mai@example.com) with the password <span className="font-mono">{demo.password}</span>.
          </p>
        </div>
      )}
    </AuthCard>
  );
}

// ------------------------------------------------------------------ SCR-02

export function AcceptInvitationPage() {
  const { token = "" } = useParams();
  const inv = useQuery({ queryKey: ["auth", "invitation", token], queryFn: () => api.getInvitation(token) });

  if (inv.isPending)
    return (
      <AuthCard title="Accept invitation">
        <LoadingBlock rows={3} label="Checking the invitation" />
      </AuthCard>
    );
  if (inv.error)
    return (
      <AuthCard title="Accept invitation">
        <Notice tone="fail" role="alert">
          {NOTICES.invitationInvalid}
        </Notice>
      </AuthCard>
    );
  const i = inv.data;
  return (
    <AuthCard
      title="Accept invitation"
      subtitle={
        <div className="flex flex-col gap-1.5">
          <span>
            Campaign: <span className="font-medium text-ink">{i.campaignName}</span>
          </span>
          <span className="flex items-center gap-2">
            Roles: <RoleChips roles={i.roles} />
          </span>
        </div>
      }
    >
      {i.accountExists ? <JoinWithAccount token={token} invitation={i} /> : <NewAccountForm token={token} invitation={i} />}
    </AuthCard>
  );
}

type InvitationView = Awaited<ReturnType<typeof api.getInvitation>>;

/** The invited email already has an account: sign in as it, then join; the password is never asked here (AC-AUTH-03.3). */
function JoinWithAccount({ token, invitation: i }: { token: string; invitation: InvitationView }) {
  const navigate = useNavigate();
  const resetSession = useResetSession();
  const session = useSessionQuery();
  const join = useMutation({
    mutationFn: () => api.acceptInvitation({ token }),
    onSuccess: (s) => {
      resetSession(s);
      void navigate(`/campaigns/${i.campaignId}`, { replace: true });
    },
  });
  const signOut = useMutation({ mutationFn: () => api.signOut(), onSuccess: () => resetSession(null) });
  const me = session.data?.user;
  const isInvitee = me?.email.toLowerCase() === i.email.toLowerCase();

  return (
    <div className="flex flex-col gap-4">
      {join.error && <ErrorBanner error={join.error} />}
      <Field label="Email" htmlFor="inv-email" hint="This is the address the invitation was sent to.">
        <Input id="inv-email" value={i.email} readOnly disabled />
      </Field>
      {session.isPending ? (
        <LoadingBlock rows={1} label="Checking your session" />
      ) : isInvitee ? (
        <Button variant="primary" loading={join.isPending} onClick={() => join.mutate()}>
          Join campaign
        </Button>
      ) : me ? (
        <>
          <Notice tone="review" role="status">
            You are signed in as {me.email}. Sign out, then sign in as {i.email} to join.
          </Notice>
          <Button loading={signOut.isPending} onClick={() => signOut.mutate()}>
            Sign out
          </Button>
        </>
      ) : (
        <>
          <Notice tone="info" role="status">
            {NOTICES.invitationExistingAccount}
          </Notice>
          <Button variant="primary" onClick={() => void navigate(`/sign-in?next=${encodeURIComponent(`/invite/${token}`)}`)}>
            <LogIn className="h-4 w-4" aria-hidden /> Sign in to join
          </Button>
        </>
      )}
      <p className="text-xs text-muted">Link expires {sgtDateTime(i.expiresAt, false)}.</p>
    </div>
  );
}

function NewAccountForm({ token, invitation: i }: { token: string; invitation: InvitationView }) {
  const navigate = useNavigate();
  const resetSession = useResetSession();
  const schema = passwordSchema(i.email).and(z.object({ displayName: z.string().trim().min(1, "Enter your display name.").max(80) }));
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { displayName: "", password: "", confirm: "" } });
  const accept = useMutation({
    mutationFn: (v: z.infer<typeof schema>) => api.acceptInvitation({ token, displayName: v.displayName, password: v.password }),
    onSuccess: (s) => {
      if (!MOCK_MODE) {
        void navigate("/sign-in", { replace: true });
        return;
      }
      resetSession(s);
      void navigate(`/campaigns/${i.campaignId}`, { replace: true });
    },
  });
  const e = form.formState.errors;
  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={form.handleSubmit((v) => accept.mutate(v))}>
      {accept.error && <ErrorBanner error={accept.error} />}
      <Field label="Email" htmlFor="inv-email" hint="This is the address the invitation was sent to.">
        <Input id="inv-email" value={i.email} readOnly disabled />
      </Field>
      <Field label="Display name" htmlFor="displayName" error={e.displayName?.message} required>
        <Input id="displayName" autoComplete="name" aria-invalid={Boolean(e.displayName)} {...form.register("displayName")} />
      </Field>
      <Field label="Password" htmlFor="password" error={e.password?.message} hint={PASSWORD_HINT} required>
        <PasswordInput id="password" autoComplete="new-password" aria-describedby="pw-hint" aria-invalid={Boolean(e.password)} {...form.register("password")} />
      </Field>
      <span id="pw-hint" className="sr-only">
        {PASSWORD_HINT}
      </span>
      <Field label="Confirm password" htmlFor="confirm" error={e.confirm?.message} required>
        <PasswordInput id="confirm" autoComplete="new-password" aria-invalid={Boolean(e.confirm)} {...form.register("confirm")} />
      </Field>
      <Button type="submit" variant="primary" loading={accept.isPending}>
        Activate account & join campaign
      </Button>
      <p className="text-xs text-muted">Link expires {sgtDateTime(i.expiresAt, false)}.</p>
    </form>
  );
}

// ------------------------------------------------------------------ SCR-03

export function ResetPasswordPage() {
  const { token = "" } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const check = useQuery({ queryKey: ["auth", "reset", token], queryFn: () => api.validateResetToken(token) });
  const schema = passwordSchema("");
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { password: "", confirm: "" } });
  const reset = useMutation({
    mutationFn: (v: z.infer<typeof schema>) => api.resetPassword({ token, password: v.password }),
    onSuccess: () => {
      toast("Password saved. Sign in with your new password.");
      void navigate("/sign-in", { replace: true });
    },
  });
  useEffect(() => {
    if (check.data?.valid) form.setFocus("password");
  }, [check.data, form]);

  if (check.isPending)
    return (
      <AuthCard title="Reset password">
        <LoadingBlock rows={2} />
      </AuthCard>
    );
  if (check.error || !check.data?.valid)
    return (
      <AuthCard title="Reset password">
        <Notice tone="fail" role="alert">
          {NOTICES.resetInvalid}
        </Notice>
      </AuthCard>
    );
  const e = form.formState.errors;
  return (
    <AuthCard
      title="Reset password"
      subtitle={
        <>
          Account: <span className="font-mono text-ink">{check.data.emailMasked}</span> · Expires {sgtDateTime(check.data.expiresAt, false)}
        </>
      }
    >
      <form className="flex flex-col gap-4" noValidate onSubmit={form.handleSubmit((v) => reset.mutate(v))}>
        {reset.error && <ErrorBanner error={reset.error} />}
        <Field label="New password" htmlFor="password" error={e.password?.message} hint={PASSWORD_HINT} required>
          <PasswordInput id="password" autoComplete="new-password" aria-invalid={Boolean(e.password)} {...form.register("password")} />
        </Field>
        <Field label="Confirm password" htmlFor="confirm" error={e.confirm?.message} required>
          <PasswordInput id="confirm" autoComplete="new-password" aria-invalid={Boolean(e.confirm)} {...form.register("confirm")} />
        </Field>
        <Button type="submit" variant="primary" loading={reset.isPending}>
          Save new password
        </Button>
        <p className="text-xs text-muted">Saving signs you out everywhere; the link works once.</p>
      </form>
    </AuthCard>
  );
}
