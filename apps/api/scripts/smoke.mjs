// Owner: Leader (Ownership.md). Smoke test after a deploy (DevOps-SRE.md §3): the liveness check
// answers and the web app is served. It never wakes the database (ADR-035).
//   APP_URL=https://… pnpm --filter @bcai/api smoke
const base = process.env.APP_URL?.replace(/\/$/, "");
if (!base) {
  console.log("APP_URL is not set yet (first deploy): smoke test skipped. Set the DEV_APP_URL / PROD_APP_URL variable.");
  process.exit(0);
}

async function check(path, test) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(base + path);
      if (await test(res)) return console.log(`ok   ${path}`);
    } catch {}
    await new Promise((r) => setTimeout(r, attempt * 2000));
  }
  console.error(`FAIL ${path}`);
  process.exitCode = 1;
}

await check("/api/health", async (res) => res.ok && (await res.json()).ok === true);
await check("/", async (res) => res.ok && (res.headers.get("content-type") ?? "").includes("text/html"));
