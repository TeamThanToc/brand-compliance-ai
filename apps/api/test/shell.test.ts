// Owner: Leader (Ownership.md). Tests of the API shell: health endpoints and the one error shape.
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { bindRoute } from "../src/bind.js";
import type { AppDeps, AppEnv, Session } from "../src/env.js";
import { defineRoutes, allow } from "@bcai/contracts";
import { z } from "zod";
import opsRoutesApp from "../src/modules/ops/routes.js";

const admin: Session = { userId: "u-admin", orgRole: "org_admin" };
const member: Session = { userId: "u-member", orgRole: "member" };

function setup(session: Session | null = null, extra: Hono<AppEnv>[] = []) {
  const logs: Record<string, unknown>[] = [];
  const deps: AppDeps = {
    version: "test-1",
    now: () => new Date("2026-12-07T10:00:00.000Z"),
    resolveSession: vi.fn(async () => session),
    probes: {
      database: vi.fn(async () => undefined),
      r2: vi.fn(async () => undefined),
      llmProvider: vi.fn(async () => ({ provider: "gemini" })),
    },
    flags: {
      isEnabled: vi.fn(async (key: string) => key === "on.enabled"),
      listAll: vi.fn(async () => ({ "auth.enabled": true, "scoring.enabled": false })),
    },
    logSink: (line) => logs.push(line),
    newRequestId: () => "req-00000001",
  };
  return { app: createApp(deps, extra), deps, logs };
}

const ERROR_KEYS = ["code", "message", "requestId"];

describe("FR-OPS-01 health endpoints", () => {
  it("AC-OPS-01.1 answers the health check without any database query", async () => {
    const { app, deps } = setup();
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, version: "test-1", time: "2026-12-07T10:00:00.000Z" });
    expect(deps.probes.database).not.toHaveBeenCalled();
    expect(deps.probes.r2).not.toHaveBeenCalled();
    expect(deps.probes.llmProvider).not.toHaveBeenCalled();
    expect(deps.resolveSession).not.toHaveBeenCalled();
    expect(deps.flags.isEnabled).not.toHaveBeenCalled();
  });

  it("AC-OPS-01.2 refuses the deep check to a non-admin with FORBIDDEN", async () => {
    for (const session of [member, null]) {
      const { app, deps } = setup(session);
      const res = await app.request("/api/health/deep");
      expect(res.status).toBe(403);
      expect((await res.json()).code).toBe("FORBIDDEN");
      expect(deps.probes.database).not.toHaveBeenCalled();
    }
  });

  it("AC-OPS-01.2 gives an org admin the deep check with every dependency", async () => {
    const { app, deps } = setup(admin);
    vi.mocked(deps.probes.r2).mockRejectedValueOnce(new Error("r2 down"));
    const res = await app.request("/api/health/deep");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.checks.database.ok).toBe(true);
    expect(body.checks.r2.ok).toBe(false);
    expect(body.checks.llmProvider).toMatchObject({ ok: true, provider: "gemini" });
  });

  it("AC-OPS-01.1 serves runtime feature flags from FlagSource without resolving a user session", async () => {
    const { app, deps } = setup(null, [opsRoutesApp]);
    const res = await app.request("/api/flags");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ flags: { "auth.enabled": true, "scoring.enabled": false } });
    expect(deps.resolveSession).not.toHaveBeenCalled();
  });
});

describe("NFR-PERF-05 the session is read only where it is used", () => {
  it("sign-in does not read an old cookie's session, and every other call does", async () => {
    const { app, deps } = setup(member);
    await app.request("/api/auth/sign-in/email", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
    expect(deps.resolveSession).not.toHaveBeenCalled();
    await app.request("/api/me");
    expect(deps.resolveSession).toHaveBeenCalledTimes(1);
  });
});

describe("FR-OPS-02 one error shape", () => {
  const testRoutes = defineRoutes([
    { operationId: "dbBoom", method: "GET", path: "/api/test/db", owner: "Leader", fr: [], access: allow.public, success: { status: 200, schema: null }, errors: [] },
    { operationId: "llmBoom", method: "GET", path: "/api/test/llm", owner: "Leader", fr: [], access: allow.public, success: { status: 200, schema: null }, errors: [] },
    {
      operationId: "echo",
      method: "POST",
      path: "/api/test/echo/:id",
      owner: "Leader",
      fr: [],
      access: allow.signedIn,
      params: z.object({ id: z.string().uuid() }),
      body: { kind: "json", schema: z.object({ n: z.number() }) },
      success: { status: 200, schema: null },
      errors: [],
    },
    { operationId: "flagged", method: "GET", path: "/api/test/flagged", owner: "Leader", fr: [], access: allow.public, success: { status: 200, schema: null }, errors: [] },
    { operationId: "badId", method: "GET", path: "/api/test/bad-id", owner: "Leader", fr: [], access: allow.public, success: { status: 200, schema: null }, errors: [] },
  ]);
  const boom = new Hono<AppEnv>();
  bindRoute(boom, testRoutes[0], () => {
    throw new Error('relation "secret_table" does not exist at SELECT * FROM secret_table');
  });
  bindRoute(boom, testRoutes[1], async () => {
    throw Object.assign(new Error("Gemini 500: upstream stack trace ..."), { name: "ProviderError" });
  });
  bindRoute(boom, testRoutes[2], (c, { params, body }) => c.json({ id: params.id, n: body.n }));
  bindRoute(boom, testRoutes[3], (c) => c.json({ ok: true }), { flag: "off.enabled" });
  // What drizzle throws when Postgres refuses a mistyped id: a query error whose cause carries SQLSTATE 22P02.
  bindRoute(boom, testRoutes[4], () => {
    const pg = Object.assign(new Error('invalid input syntax for type uuid: "abc"'), { code: "22P02" });
    throw Object.assign(new Error('Failed query: select * from "asset_version" where id = $1'), { name: "DrizzleQueryError", cause: pg });
  });

  it("AC-OPS-02.1 answers a forced database error and a forced provider error with only code, message and requestId, and logs the request id", async () => {
    for (const path of ["/api/test/db", "/api/test/llm"]) {
      const { app, logs } = setup(null, [boom]);
      const res = await app.request(path);
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(Object.keys(body).sort()).toEqual(ERROR_KEYS);
      expect(body.code).toBe("INTERNAL");
      expect(body.requestId).toBe("req-00000001");
      const text = JSON.stringify(body) + JSON.stringify(logs);
      expect(text).not.toMatch(/secret_table|Gemini 500|stack/);
      expect(logs.some((l) => l.event === "unhandled_error" && l.requestId === "req-00000001")).toBe(true);
      expect(res.headers.get("x-request-id")).toBe("req-00000001");
    }
  });

  it("AC-OPS-02.1 uses the same shape for unknown paths, invalid input and flags that are off", async () => {
    const { app } = setup(member, [boom]);
    const cases: [string, RequestInit | undefined, number, string][] = [
      ["/api/nothing-here", undefined, 404, "NOT_FOUND"],
      ["/api/test/echo/not-a-uuid", { method: "POST", body: JSON.stringify({ n: 1 }) }, 400, "VALIDATION_FAILED"],
      ["/api/test/echo/0190f0b4-7d5e-7a8b-9c1d-2e3f4a5b6c7d", { method: "POST", body: "{bad json" }, 400, "VALIDATION_FAILED"],
      ["/api/test/flagged", undefined, 404, "NOT_FOUND"],
      ["/api/test/bad-id", undefined, 404, "NOT_FOUND"],
    ];
    for (const [path, init, status, code] of cases) {
      const res = await app.request(path, init);
      expect(res.status, path).toBe(status);
      const body = await res.json();
      expect(Object.keys(body).sort()).toEqual(ERROR_KEYS);
      expect(body.code).toBe(code);
      expect(JSON.stringify(body)).not.toMatch(/asset_version|22P02|syntax/);
    }
    const ok = await app.request("/api/test/echo/0190f0b4-7d5e-7a8b-9c1d-2e3f4a5b6c7d", { method: "POST", body: JSON.stringify({ n: 2 }) });
    expect(await ok.json()).toEqual({ id: "0190f0b4-7d5e-7a8b-9c1d-2e3f4a5b6c7d", n: 2 });
  });

  it("keeps a valid incoming x-request-id", async () => {
    const { app } = setup();
    const res = await app.request("/api/nothing-here", { headers: { "x-request-id": "client-abc-123" } });
    expect((await res.json()).requestId).toBe("client-abc-123");
  });
});

describe("NFR-SEC-04 browser protections", () => {
  it("NFR-SEC-04 sends CSP, frame-ancestors, HSTS, nosniff and Referrer-Policy on API answers", async () => {
    const { app } = setup();
    const res = await app.request("/api/health");
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers.get("strict-transport-security")).toContain("max-age=");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
  });

  it("NFR-SEC-04 refuses a cross-site form post before any route runs", async () => {
    const { app } = setup(admin);
    const res = await app.request("/api/health/deep", {
      method: "POST",
      headers: { origin: "https://attacker.example.com", "content-type": "application/x-www-form-urlencoded" },
      body: "a=1",
    });
    expect(res.status).toBe(403);
    expect(Object.keys(await res.json()).sort()).toEqual(ERROR_KEYS);
    const json = await app.request("/api/health/deep", {
      method: "POST", headers: { "sec-fetch-site": "cross-site", "content-type": "application/json" }, body: "{}",
    });
    expect(json.status).toBe(403);
  });
});
