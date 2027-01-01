import { neonConfig } from "@neondatabase/serverless";
import { afterEach, expect, it, vi } from "vitest";
import { createDb, HTTP_QUERY_BUDGET } from "./index.js";

const url = "postgres://user:pass@ep-test-123.ap-southeast-1.aws.neon.tech/db";
const answer = () => Response.json({ command: "SELECT", rowCount: 1, fields: [{ name: "n", dataTypeID: 23 }], rows: [["7"]] });

afterEach(() => {
  neonConfig.fetchFunction = undefined;
  neonConfig.poolQueryViaFetch = false;
});

it("NFR-PERF-05 a request's reads go over HTTP, to stay inside the Worker CPU limit", async () => {
  const fetched = vi.fn(async () => answer());
  neonConfig.fetchFunction = fetched;
  const { db, close } = createDb(url, { http: true });
  expect((await db.$client.query("select 7 as n")).rows).toEqual([{ n: 7 }]);
  expect(fetched).toHaveBeenCalledTimes(1);
  await close();
});

it("NFR-PERF-05 stops using HTTP before the Free plan's 50 subrequests run out", async () => {
  neonConfig.fetchFunction = async () => answer();
  const { db, close } = createDb(url, { http: true });
  for (let i = 0; i < HTTP_QUERY_BUDGET; i++) await db.$client.query("select 7 as n");
  expect(db.$client.listenerCount("acquire")).toBe(0);
  db.$client.query("select 7 as n").catch(() => {});
  expect(db.$client.listenerCount("acquire")).toBe(1);
  await close().catch(() => {});
});

it("NFR-PERF-05 queue and cron pools stay on the WebSocket", async () => {
  const { db, close } = createDb(url);
  expect(db.$client.listenerCount("connect")).toBe(1);
  await close();
});
