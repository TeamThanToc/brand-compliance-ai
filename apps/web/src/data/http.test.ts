import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isUnknownOutcome, request, UNKNOWN_OUTCOME_MESSAGE } from "./http";

beforeEach(() => vi.stubGlobal("location", { origin: "https://app.example" }));
afterEach(() => vi.unstubAllGlobals());

const answer = (res: Response | Error) =>
  vi.stubGlobal("fetch", vi.fn(async () => {
    if (res instanceof Error) throw res;
    return res;
  }));
const failure = (method: string) => request(method, "/api/x").then(
  () => { throw new Error("expected a failure"); },
  (e: unknown) => e as { message: string },
);

describe("FR-OPS-02 a write whose outcome is unknown never claims that nothing was saved", () => {
  it.each([
    ["a lost connection", new TypeError("fetch failed")],
    ["a non-JSON 503 from the platform", new Response("Worker exceeded CPU time limit", { status: 503 })],
    ["an INTERNAL answer", Response.json({ code: "INTERNAL", message: "Something went wrong.", requestId: "req-1" }, { status: 500 })],
    ["a success answer whose body is lost", new Response("<html>", { status: 201 })],
  ])("after %s", async (_name, res) => {
    answer(res);
    const e = await failure("POST");
    expect(e.message).toBe(UNKNOWN_OUTCOME_MESSAGE);
    expect(isUnknownOutcome(e)).toBe(true);
  });

  it("keeps the answer of a refused write", async () => {
    answer(Response.json({ code: "VALIDATION_FAILED", message: "Bad name.", requestId: "req-2" }, { status: 400 }));
    const e = await failure("POST");
    expect(e.message).toBe("Bad name.");
    expect(isUnknownOutcome(e)).toBe(false);
  });

  it("does not treat a failed read as an unknown write", async () => {
    vi.useFakeTimers();
    answer(new TypeError("fetch failed"));
    const failed = failure("GET");
    await vi.runAllTimersAsync();
    expect(isUnknownOutcome(await failed)).toBe(false);
    vi.useRealTimers();
  });
});

describe("NFR-PERF a read that hits a passing server fault is tried again", () => {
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
