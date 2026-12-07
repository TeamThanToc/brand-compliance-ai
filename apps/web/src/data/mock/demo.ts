// Owner: Leader (Ownership.md). Controls that exist only in the prototype (mock mode): quick sign-in as
// a fixture persona, reset of the demo data, and the outcome of the next AI scoring. They are not part
// of DataAccessClient and disappear when the app talks to the real API.
import type { SessionUser } from "@bcai/contracts";
import { DEMO_PASSWORD, db, resetDemo, type ScoringOutcome } from "./db";
import { call, record } from "./core";
import { clearFiles } from "./files";
import { sessionOf } from "./auth";

export interface Persona {
  userId: string;
  name: string;
  email: string;
  summary: string;
}

export const demo = {
  password: DEMO_PASSWORD,

  personas(): Persona[] {
    const s = db();
    const roleText = (userId: string) => {
      const parts = s.memberships
        .filter((m) => m.userId === userId)
        .map((m) => `${m.roles.join(" + ")} in ${s.campaigns.find((c) => c.id === m.campaignId)?.name ?? m.campaignId}`);
      const u = s.users.find((x) => x.id === userId);
      if (u?.orgRole === "org_admin") parts.unshift("org admin");
      return parts.join(" · ") || "no campaign roles";
    };
    return s.users.map((u) => ({ userId: u.id, name: u.displayName, email: u.email, summary: roleText(u.id) }));
  },

  signInAs(userId: string): Promise<SessionUser> {
    return call((s) => {
      const u = s.users.find((x) => x.id === userId);
      if (!u) throw new Error("Unknown persona");
      s.session = { userId: u.id, failedSignIns: 0, lockedUntil: null };
      record(s, u, "SIGNED_IN", { detail: { via: "demo persona" } });
      return sessionOf(s, u);
    }, 150);
  },

  async reset(): Promise<void> {
    resetDemo();
    await clearFiles();
  },

  scoringOutcome(): ScoringOutcome {
    return db().demo.scoringOutcome;
  },

  setScoringOutcome(outcome: ScoringOutcome): void {
    db().demo.scoringOutcome = outcome;
    void call(() => undefined, 0);
  },
};

export type { ScoringOutcome };
