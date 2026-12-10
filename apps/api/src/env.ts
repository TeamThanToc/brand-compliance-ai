// Owner: Leader (Ownership.md). Types shared by the shell and every module's routes.ts.
import type { Hono } from "hono";
import type { OrgRole } from "@bcai/contracts";
import type { BetterAuthProvider } from "./modules/auth/provider.js";

/** Worker bindings and secrets (Process.md §2). Every field is optional so tests can build the app without them. */
export interface Bindings {
  APP_VERSION?: string;
  /** app_rw role, never migrator. */
  DATABASE_URL?: string;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  GEMINI_API_KEY?: string;
  /** File store: the KV store of ADR-064 (built from FILES in src/index.ts) or an R2 bucket. */
  BUCKET?: { head(key: string): Promise<unknown> };
  /** Workers KV namespace that holds the files (ADR-064). */
  FILES?: import("./kv-bucket.js").KvNamespaceLike;
  /** Queue producer for scoring and extraction work (M2). */
  WORK?: { send(body: unknown, options?: { delaySeconds?: number }): Promise<void> };
  LLM_PROVIDER?: string;
  LLM_MODEL?: string;
  AI_DAILY_CAP?: string;
  AI_CONCURRENCY?: string;
  AI_MIN_INTERVAL_MS?: string;
  AI_TIMEOUT_S?: string;
  WATCHDOG_DELAY_S?: string;
  QUOTE_SIMILARITY?: string;
}

/** The signed-in person. Campaign roles are checked by M5's permission matrix, not here. */
export interface Session {
  userId: string;
  orgRole: OrgRole;
}

/** Log fields: ids, codes and status only; never file contents, prompts or tokens (Architecture.md §10). */
export type LogFields = Record<string, string | number | boolean | null | undefined>;

export interface Logger {
  info(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
}

export interface ProbeResult {
  /** Name of the model provider, for the llmProvider probe. */
  provider?: string;
}

/** Checks behind GET /api/health/deep (FR-OPS-01). Each throws when the dependency is down. */
export interface HealthProbes {
  database(env: Bindings): Promise<void>;
  r2(env: Bindings): Promise<void>;
  llmProvider(env: Bindings): Promise<ProbeResult>;
}

/** Feature flags `<module>.enabled`, off by default (Process.md, DevOps-SRE.md §3). */
export interface FlagSource {
  isEnabled(key: string, env: Bindings): Promise<boolean>;
  listAll?(env: Bindings): Promise<Record<string, boolean>>;
}

/**
 * What the shell needs from the outside world. src/index.ts wires the real ones;
 * tests pass fakes to createApp().
 */
export interface AppDeps {
  version: string;
  now(): Date;
  /** Reads the session from the request. M6 (FR-AUTH-01) supplies the Better Auth one. */
  resolveSession(request: Request, env: Bindings): Promise<Session | null>;
  authProvider?: BetterAuthProvider;
  probes: HealthProbes;
  flags: FlagSource;
  /** Receives one JSON object per log line. */
  logSink(line: Record<string, unknown>): void;
  newRequestId(): string;
}

export type AppEnv = {
  Bindings: Bindings;
  Variables: {
    requestId: string;
    session: Session | null;
    log: Logger;
    deps: AppDeps;
  };
};

/** What each apps/api/src/modules/<module>/routes.ts exports by default. */
export type ModuleApp = Hono<AppEnv>;
