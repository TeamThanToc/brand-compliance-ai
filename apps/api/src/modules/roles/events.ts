import type { AuthorizedActor, SqlExecutor } from "./authorization.js";

export interface CampaignEvent {
  action: string;
  actor: AuthorizedActor;
  campaignId: string;
  detail: Record<string, unknown>;
  assetId?: string;
  packRef?: string;
}

/** Adapt to M4's recordEvent() with the supplied transaction. */
export type RecordCampaignEvent = (tx: SqlExecutor, event: CampaignEvent) => Promise<void>;
