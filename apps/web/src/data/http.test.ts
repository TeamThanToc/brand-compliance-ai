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
    answer(new TypeError("fetch failed"));
    expect(isUnknownOutcome(await failure("GET"))).toBe(false);
  });
});
