// Owner: Leader (Ownership.md). After a change to a version, every module view that shows versions is
// refreshed (ADR-060: a mutation invalidates the keys it changes). Query keys start with the module.
import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

const VERSION_VIEWS = ["assets", "scoring", "review", "release", "history", "campaigns", "notifications"] as const;

export function useInvalidate() {
  const qc = useQueryClient();
  return useCallback((modules: readonly string[] = VERSION_VIEWS) => Promise.all(modules.map((m) => qc.invalidateQueries({ queryKey: [m] }))), [qc]);
}

/** A fresh idempotency key for one user action (FR-ASSET-04, FR-REVIEW-08, FR-REL-02). */
export const idempotencyKey = () => `idem_${crypto.randomUUID()}`;
