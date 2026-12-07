// Owner: Leader (Ownership.md). Media query as React state, for the ≥ 1280 px split screens (UX-UI.md §6.1).
import { useSyncExternalStore } from "react";

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", onChange);
      return () => m.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => true,
  );
}

/** The review desktop minimum (SCR-11, SCR-13, SCR-21). */
export const useWideScreen = () => useMediaQuery("(min-width: 1280px)");
