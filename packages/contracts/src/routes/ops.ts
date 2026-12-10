// Owner: Leader (Ownership.md). Health endpoints, built with the foundation during the prototype.
import { z } from "zod";
import { allow, defineRoutes } from "../route.js";
import { IsoUtcSchema } from "../schemas/common.js";
import { DeepHealthResponseSchema, FeatureFlagsResponseSchema } from "../schemas/ops.js";

export const opsRoutes = defineRoutes([
  {
    operationId: "getHealth",
    method: "GET",
    path: "/api/health",
    owner: "Leader",
    fr: ["FR-OPS-01"],
    access: allow.public,
    success: { status: 200, schema: z.object({ ok: z.literal(true), version: z.string(), time: IsoUtcSchema }) },
    errors: [],
  },
  {
    operationId: "runDeepHealthCheck",
    method: "GET",
    path: "/api/health/deep",
    owner: "Leader",
    fr: ["FR-OPS-01"],
    screens: ["SCR-24"],
    access: allow.orgAdmin,
    success: { status: 200, schema: DeepHealthResponseSchema },
    errors: [],
  },
  {
    operationId: "getFeatureFlags",
    method: "GET",
    path: "/api/flags",
    owner: "Leader",
    fr: ["FR-OPS-01"],
    access: allow.public,
    success: { status: 200, schema: FeatureFlagsResponseSchema },
    errors: [],
  },
]);
