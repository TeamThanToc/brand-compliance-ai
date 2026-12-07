// Owner: Leader (Ownership.md). SCR-26 error states: 404 (missing, or not a member: nothing is revealed),
// 403 (role missing) and unexpected errors with the request id (FR-ROLE-03, FR-OPS-02).
import { CircleQuestionMark, House, OctagonExclamationPoint, RefreshCw, ShieldExclamationPoint } from "lucide-react";
import { useEffect, useRef } from "react";
import { useLocation, useRouteError } from "react-router";
import { ErrorBanner } from "../components/feedback";
import { Button, LinkButton } from "../components/ui";
import { toApiError } from "../data/errors";
import { API_ERROR_MESSAGES } from "../lib/copy";

type Kind = 404 | 403 | 500;

const COPY: Record<Kind, { title: string; body: string }> = {
  404: { title: "404 — Page or resource not found", body: "We could not find that item, or you do not have access to its campaign." },
  403: { title: "403 — You do not have access", body: API_ERROR_MESSAGES.FORBIDDEN },
  500: { title: "Something went wrong", body: API_ERROR_MESSAGES.INTERNAL },
};

export function ErrorState({ kind, requestId }: { kind: Kind; requestId?: string }) {
  const h1 = useRef<HTMLHeadingElement>(null);
  useEffect(() => h1.current?.focus(), []);
  const Icon = kind === 404 ? CircleQuestionMark : kind === 403 ? ShieldExclamationPoint : OctagonExclamationPoint;
  return (
    <div className="mx-auto mt-10 max-w-lg rounded-lg border border-line bg-surface p-6 text-center">
      <Icon className="mx-auto size-10 text-faint" aria-hidden />
      <h1 ref={h1} tabIndex={-1} className="mt-3 outline-none">
        {COPY[kind].title}
      </h1>
      <p className="mt-2 text-muted">{COPY[kind].body}</p>
      {requestId && (
        <p className="mt-3 text-xs text-muted">
          Request ID: <span className="font-mono select-all">{requestId}</span>
        </p>
      )}
      <div className="mt-5 flex justify-center gap-2">
        <LinkButton to="/" variant="primary" icon={<House className="size-4" aria-hidden />}>
          Go to Home
        </LinkButton>
        {kind === 500 && (
          <Button icon={<RefreshCw className="size-4" aria-hidden />} onClick={() => location.reload()}>
            Reload page
          </Button>
        )}
      </div>
    </div>
  );
}

/** What a page shows when its main query failed: a full error state for 404/403, a banner otherwise. */
export function QueryError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const e = toApiError(error);
  if (e.code === "NOT_FOUND") return <ErrorState kind={404} requestId={e.requestId} />;
  if (e.code === "FORBIDDEN") return <ErrorState kind={403} requestId={e.requestId} />;
  return <ErrorBanner error={e} onReload={onRetry} />;
}

export function StatusPage() {
  const { pathname, state } = useLocation() as { pathname: string; state?: { requestId?: string } };
  const kind: Kind = pathname === "/403" ? 403 : pathname === "/error" ? 500 : 404;
  return <ErrorState kind={kind} requestId={state?.requestId} />;
}

export function RouteErrorBoundary() {
  const error = useRouteError();
  const e = toApiError(error);
  const kind: Kind = e.code === "NOT_FOUND" ? 404 : e.code === "FORBIDDEN" ? 403 : 500;
  return (
    <div className="px-4">
      <ErrorState kind={kind} requestId={e.requestId} />
    </div>
  );
}
