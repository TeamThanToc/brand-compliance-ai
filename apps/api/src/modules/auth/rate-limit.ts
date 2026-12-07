import { schema, type Db } from "@bcai/db";
import { eq, sql } from "drizzle-orm";
import { tokenHash } from "../../../../../packages/domain/src/auth/one-time-links.js";
import { addFailedSignIn, canTrySignIn, nextAttemptExpiry, type SignInAttempts } from "../../../../../packages/domain/src/auth/sign-in-attempts.js";
import { ApiFailure } from "../../errors.js";

export type AuthTransaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

export async function lockSignInEmail(tx: AuthTransaction, email: string) {
  const identifier = "auth/sign-in-attempts/" + await tokenHash(email.trim().toLowerCase());
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${identifier}, 0))`);
  return identifier;
}

function readAttempts(value: string | undefined): SignInAttempts {
  if (!value) return { failures: [], lockedUntil: 0 };
  const state: SignInAttempts = JSON.parse(value);
  return state;
}

export async function limitSignIn(
  db: Db,
  email: string,
  now: Date,
  signIn: (tx: AuthTransaction) => Promise<Response>,
) {
  const timestamp = now.getTime();
  return db.transaction(async (tx) => {
    const identifier = await lockSignInEmail(tx, email);
    const [row] = await tx.select().from(schema.verification).where(eq(schema.verification.identifier, identifier));
    const attempts = readAttempts(row && Date.parse(row.expiresAt) > timestamp ? row.value : undefined);
    if (!canTrySignIn(attempts, timestamp)) throw new ApiFailure("RATE_LIMITED");

    const response = await signIn(tx);
    if (response.ok) {
      await tx.delete(schema.verification).where(eq(schema.verification.identifier, identifier));
    } else if (response.status === 400 || response.status === 401 || response.status === 403) {
      const failure = addFailedSignIn(attempts, timestamp);
      const value = JSON.stringify(failure);
      const expiresAt = new Date(nextAttemptExpiry(failure)).toISOString();
      if (row) await tx.update(schema.verification).set({ value, expiresAt, updatedAt: now.toISOString() }).where(eq(schema.verification.id, row.id));
      else await tx.insert(schema.verification).values({ identifier, value, expiresAt });
    }
    return response;
  });
}
