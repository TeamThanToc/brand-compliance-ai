import type { AppDeps } from "../../env.js";
import type { RecordCampaignEvent } from "./members.js";
import type { RecordDenial } from "./authorization.js";

export interface RoleHistory {
  recordEvent: RecordCampaignEvent;
  recordDenied: RecordDenial;
}

declare module "../../env.js" {
  interface AppDeps { roleHistory?: RoleHistory }
}

// M4 supplies the shared writer. A missing writer must roll back the mutation.
export function historyFor(deps: AppDeps): RoleHistory {
  function missing(): never { throw new Error("Campaign history writer is not configured"); }
  return deps.roleHistory ?? { recordEvent: missing, recordDenied: missing };
}
