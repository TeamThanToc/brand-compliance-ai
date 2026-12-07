// Owner: Leader (Ownership.md) for the shell; each slot owns its src/modules/<module>/ folder.
// Worker entry: Hono routes, queue consumers, cron (Architecture.md §4). Module routes live in src/modules/<module>/routes.ts and are registered through the generated src/modules.gen.ts.
// The leader builds the shell at the prototype step after the docs-v1.0 freeze (process doc, execution step 1).
export {};
