// Owner: Leader (Ownership.md). Drizzle Kit generates SQL from src/schema (Data.md §9).
// Triggers and roles go in custom migrations: pnpm --filter @bcai/db generate --custom --name <module>_<rule>.
// One migration PR merges at a time; Squawk lints every file in migrations/ on the gatekeeper.
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./migrations",
  strict: true,
  verbose: true,
});
