import { registerHooks } from "node:module";

const mapped = new Map(
  ["@playwright/test", "@axe-core/playwright"].map((pkg) => [pkg, import.meta.resolve(pkg)]),
);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = mapped.get(specifier);
    if (resolved) return { url: resolved, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
