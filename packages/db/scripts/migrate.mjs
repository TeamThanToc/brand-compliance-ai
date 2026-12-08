// Owner: Leader (Ownership.md §5). Applies packages/db/migrations to one database (DevOps-SRE.md §2).
//   DATABASE_URL_MIGRATOR=… pnpm --filter @bcai/db migrate   (deploy.yml, migrator role)
//   CI_DATABASE_URL=…       pnpm --filter @bcai/db migrate   (gatekeeper, Neon ci branch)
// Without a URL it skips on a laptop and fails on a GitHub runner, so a missing secret never passes silently.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { migrate } from "drizzle-orm/neon-serverless/migrator";

const url = process.env.DATABASE_URL_MIGRATOR || process.env.CI_DATABASE_URL;
if (!url) {
  if (process.env.GITHUB_ACTIONS) {
    console.error("migrate: set DATABASE_URL_MIGRATOR or CI_DATABASE_URL");
    process.exit(1);
  }
  console.log("migrate: no database URL, skipped");
  process.exit(0);
}

neonConfig.webSocketConstructor ??= globalThis.WebSocket;
const migrationsFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../migrations");
const pool = new Pool({ connectionString: url });
try {
  await migrate(drizzle(pool), { migrationsFolder });
  console.log("migrate: up to date");
} finally {
  await pool.end();
}
