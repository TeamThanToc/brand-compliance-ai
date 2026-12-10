import type { AppDeps, Bindings } from "../../env.js";
import type { RecordCampaignEvent } from "./events.js";
import type { RecordDenial } from "./authorization.js";

export interface RoleHistory {
  recordEvent: RecordCampaignEvent;
  recordDenied: RecordDenial;
}

declare module "../../env.js" {
  interface AppDeps { roleHistory?: (env: Bindings) => RoleHistory }
}

// M4 supplies the shared writer (the Worker wires it per request, for its database binding).
// A missing writer must roll back the mutation.
export function historyFor(deps: AppDeps, env: Bindings): RoleHistory {
  function missing(): never { throw new Error("Campaign history writer is not configured"); }
  return deps.roleHistory?.(env) ?? { recordEvent: missing, recordDenied: missing };
}
