// Owner: Leader (Ownership.md). The server's feature flags (GET /api/flags) for components. Against the real
// API a flag is on only if the server says so, so components must read flags through useFlag(), not through
// isEnabled() without server values (that answers "off" for every flag in http mode).
import { createContext, useContext } from "react";
import { isEnabled } from "./flags";

export const FlagsContext = createContext<Readonly<Record<string, boolean>> | undefined>(undefined);

export function useServerFlags() {
  return useContext(FlagsContext);
}

/** Whether `flag` is on, with the server's values. Call it like any hook: before early returns. */
export function useFlag(flag: string): boolean {
  return isEnabled(flag, useContext(FlagsContext));
}
