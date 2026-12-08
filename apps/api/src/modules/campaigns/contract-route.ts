import { campaignRoutes } from "@bcai/contracts";

type CampaignRoute = (typeof campaignRoutes)[number];

/** Look a campaign route up by operationId, so an added contract route never shifts a handler. */
export const campaignRoute = <Id extends CampaignRoute["operationId"]>(operationId: Id) =>
  campaignRoutes.find((r): r is Extract<CampaignRoute, { operationId: Id }> => r.operationId === operationId)!;
