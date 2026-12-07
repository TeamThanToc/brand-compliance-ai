// Owner: M2 (Ownership.md). Scoring progress and Retry; the scoring job itself is a queue consumer, not a route.
import { z } from "zod";
import { allow, defineRoutes } from "../route.js";
import { IdSchema } from "../schemas/common.js";
import { AssetVersionSchema } from "../schemas/assets.js";
import { ScoringProgressResponseSchema } from "../schemas/scoring.js";

const VersionParams = z.object({ versionId: IdSchema });

export const scoringRoutes = defineRoutes([
  {
    operationId: "getScoringProgress",
    method: "GET",
    path: "/api/versions/:versionId/progress",
    owner: "M2",
    fr: ["FR-SCORE-13"],
    screens: ["SCR-10"],
    access: allow.member,
    params: VersionParams,
    success: { status: 200, schema: ScoringProgressResponseSchema },
    errors: [],
  },
  {
    operationId: "retryScoring",
    method: "POST",
    path: "/api/versions/:versionId/retry",
    owner: "M2",
    fr: ["FR-SCORE-10"],
    screens: ["SCR-10"],
    access: allow.roles("maker"),
    params: VersionParams,
    idempotent: true,
    success: { status: 200, schema: AssetVersionSchema },
    errors: ["INVALID_TRANSITION", "CAMPAIGN_INACTIVE"],
  },
]);
