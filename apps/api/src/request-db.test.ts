import { it, expect, vi } from "vitest";
import { afterRequest, requestDb, withRequestDb } from "./request-db.js";

it("AC-AUTH-01.1 shares a lazy database only within one request and cleans up after errors", async () => {
  const env = { DATABASE_URL: "unused" };
  const close = vi.fn(async () => {});
  const factory = vi.fn(() => ({ db: {} as ReturnType<typeof requestDb>["db"], close }));
  await withRequestDb(env, async () => {}, factory);
  expect(factory).not.toHaveBeenCalled();
  await Promise.all([1,2].map(async () => {
    await expect(withRequestDb(env, async scoped => {
      const a = requestDb(scoped);
      await a.close();
      expect(requestDb(scoped).db).toBe(a.db);
      throw Error("route failed");
    }, factory)).rejects.toThrow("route failed");
  }));
  expect(factory).toHaveBeenCalledTimes(2);
  expect(close).toHaveBeenCalledTimes(2);
  expect(factory.mock.results[0]?.value.db).not.toBe(factory.mock.results[1]?.value.db);
});

it("AC-AUTH-01.1 opens just one pool for session, flags and handler and closes it once", async () => {
  const close = vi.fn(async () => {});
  const factory = vi.fn(() => ({ db: {} as ReturnType<typeof requestDb>["db"], close }));
  await withRequestDb({ DATABASE_URL: "unused" }, async env => {
    for (let i = 0; i < 3; i++) await requestDb(env).close();
    expect(close).not.toHaveBeenCalled();
    expect(factory).toHaveBeenCalledTimes(1);
  }, factory);
  expect(close).toHaveBeenCalledTimes(1);
});

it("NFR-PERF-05 work that goes on after the answer gets its own connection, not the one the request closes", async () => {
  const factory = vi.fn(() => ({ db: {} as ReturnType<typeof requestDb>["db"], close: async () => {} }));
  await withRequestDb({ DATABASE_URL: "postgres://user:pass@localhost/db", LLM_MODEL: "m" }, async env => {
    const shared = requestDb(env);
    const own = requestDb(afterRequest(env));
    expect(own.db).not.toBe(shared.db);
    expect(afterRequest(env).LLM_MODEL).toBe("m");
    await own.close();
  }, factory);
  expect(factory).toHaveBeenCalledTimes(1);
});
