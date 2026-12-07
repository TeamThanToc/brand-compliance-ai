// Owner: Leader (Ownership.md). Prototype-only controls (mock mode): switch persona, choose the outcome
// of the next AI scoring, reset the demo data. Not part of the product; hidden against the real API.
import { useQueryClient } from "@tanstack/react-query";
import { FlaskConical, RotateCcw, UserRound, X } from "lucide-react";
import { Popover } from "radix-ui";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useToast } from "../components/feedback";
import { Button, cx } from "../components/ui";
import { demo, type ScoringOutcome } from "../data/mock";
import { useResetSession } from "./session";

const OUTCOMES: { value: ScoringOutcome; label: string; hint: string }[] = [
  { value: "realistic", label: "Realistic", hint: "Logo PASS, brand REVIEW with a manual check, MAS PASS" },
  { value: "pass", label: "All pass", hint: "Every check PASS" },
  { value: "fail", label: "Foreign logo", hint: "Check 01 FAIL by gate G1 (NF-LG-09)" },
  { value: "timeout", label: "Timeout", hint: "Check 02 fails with timeout; Retry recovers" },
  { value: "quota_reached", label: "Quota reached", hint: "Every check fails with quota_reached (UC-14)" },
];

export function DemoPanel({ currentUserId }: { currentUserId: string | null }) {
  const [outcome, setOutcome] = useState<ScoringOutcome>(demo.scoringOutcome());
  const [busy, setBusy] = useState<string | null>(null);
  const resetSession = useResetSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();

  const switchTo = async (userId: string) => {
    setBusy(userId);
    try {
      const s = await demo.signInAs(userId);
      resetSession(s);
      void navigate("/");
      toast(`Signed in as ${s.user.displayName}`, "info");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="fixed bottom-4 left-4 z-40 inline-flex items-center gap-2 rounded-full bg-hero px-3.5 py-2 text-sm font-medium text-hero-text shadow-md no-print hover:bg-brand-hover"
        >
          <FlaskConical className="size-4 text-hero-accent" aria-hidden /> Demo controls
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content side="top" align="start" sideOffset={8} className="z-50 w-[min(94vw,420px)] animate-fade-in rounded-lg border border-line bg-surface p-5 shadow-md">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="eyebrow">Prototype only</p>
              <p className="text-h3">Demo controls</p>
              <p className="text-xs text-muted">Mock data from fixtures/ · fictional people and files (ADR-022)</p>
            </div>
            <Popover.Close aria-label="Close" className="rounded-sm p-1 text-muted hover:bg-subtle">
              <X className="size-4" aria-hidden />
            </Popover.Close>
          </div>

          <p className="mt-4 text-xs font-medium tracking-[0.06em] text-faint uppercase">Sign in as</p>
          <ul className="mt-1 flex max-h-64 flex-col gap-1 overflow-y-auto">
            {demo.personas().map((p) => (
              <li key={p.userId}>
                <button
                  type="button"
                  onClick={() => void switchTo(p.userId)}
                  disabled={busy !== null}
                  className={cx(
                    "flex w-full items-start gap-2.5 rounded-md border px-2.5 py-2 text-left hover:bg-canvas disabled:opacity-60",
                    p.userId === currentUserId ? "border-brand bg-brand-subtle" : "border-transparent",
                  )}
                >
                  <UserRound className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">
                      {p.name} {p.userId === currentUserId && <span className="text-xs text-muted">(current)</span>}
                    </span>
                    <span className="block text-xs text-muted">{p.summary}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-muted">
            Every demo account uses the password <span className="font-mono">{demo.password}</span>.
          </p>

          <label htmlFor="demo-outcome" className="mt-4 block text-xs font-medium tracking-[0.06em] text-faint uppercase">
            Next AI scoring
          </label>
          <select
            id="demo-outcome"
            value={outcome}
            onChange={(e) => {
              const v = e.target.value as ScoringOutcome;
              setOutcome(v);
              demo.setScoringOutcome(v);
            }}
            className="mt-1 h-10 w-full rounded-md border border-control bg-surface px-3 text-body"
          >
            {OUTCOMES.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-muted">{OUTCOMES.find((o) => o.value === outcome)?.hint}</p>

          <div className="mt-4 flex justify-end">
            <Button
              size="sm"
              variant="secondary"
              icon={<RotateCcw className="size-4" aria-hidden />}
              loading={busy === "reset"}
              onClick={async () => {
                setBusy("reset");
                await demo.reset();
                setOutcome(demo.scoringOutcome());
                await qc.invalidateQueries();
                setBusy(null);
                toast("Demo data reset to the fixtures", "info");
              }}
            >
              Reset demo data
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
