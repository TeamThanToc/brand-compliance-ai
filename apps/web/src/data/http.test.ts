// Owner: Leader (Ownership.md). Reading again after a passing server fault (NFR-PERF-05).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { request } from "./http";

beforeEach(() => vi.stubGlobal("location", { origin: "https://app.example" }));
afterEach(() => vi.unstubAllGlobals());

describe("NFR-PERF-05 a read that hits a passing server fault is tried again", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const cpuPage = () => new Response("Worker exceeded CPU time limit", { status: 503 });
  const internal = () => Response.json({ code: "INTERNAL", message: "Something went wrong.", requestId: "req-1" }, { status: 500 });
  const run = async (method: string, ...answers: (() => Response)[]) => {
    const fetched = vi.fn(async () => (answers.length > 1 ? answers.shift()! : answers[0]!)());
    vi.stubGlobal("fetch", fetched);
    const settled = request(method, "/api/x").then((value) => ({ value }), (error: { code: string }) => ({ error }));
    await vi.runAllTimersAsync();
    return { fetched, ...(await settled) };
  };

  it("returns the data once the server answers", async () => {
    const r = await run("GET", cpuPage, internal, () => Response.json({ ok: 1 }));
    expect(r).toMatchObject({ value: { ok: 1 } });
    expect(r.fetched).toHaveBeenCalledTimes(3);
  });

  it("gives up after two retries", async () => {
    const r = await run("GET", internal);
    expect(r).toMatchObject({ error: { code: "INTERNAL" } });
    expect(r.fetched).toHaveBeenCalledTimes(3);
  });

  it.each(["POST", "PUT", "DELETE"])("never repeats a %s", async (method) => {
    expect((await run(method, internal)).fetched).toHaveBeenCalledTimes(1);
  });

  it("does not repeat an answer such as NOT_FOUND", async () => {
    const r = await run("GET", () => Response.json({ code: "NOT_FOUND", requestId: "req-3" }, { status: 404 }));
    expect(r.fetched).toHaveBeenCalledTimes(1);
  });
});
