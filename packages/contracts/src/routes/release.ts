// Owner: M4 (Ownership.md). Release list, release with gates, manifest and export.
import { z } from "zod";
import { allow, defineRoutes } from "../route.js";
import { IdSchema } from "../schemas/common.js";
import { ReleaseCandidateItemSchema, ReleaseListItemSchema, ReleaseRecordSchema } from "../schemas/release.js";

export const releaseRoutes = defineRoutes([
  {
    operationId: "listReleaseCandidates",
    method: "GET",
    path: "/api/releases/candidates",
    owner: "M4",
    fr: ["FR-REL-01", "FR-REL-03"],
    screens: ["SCR-15"],
    access: allow.signedIn,
    success: { status: 200, schema: z.array(ReleaseCandidateItemSchema) },
    errors: [],
  },
  {
    operationId: "listReleases",
    method: "GET",
    path: "/api/releases",
    owner: "M4",
    fr: ["FR-REL-04"],
    screens: ["SCR-15"],
    access: allow.signedIn,
    success: { status: 200, schema: z.array(ReleaseListItemSchema) },
    errors: [],
  },
  {
    operationId: "releaseVersion",
    method: "POST",
    path: "/api/versions/:versionId/release",
    owner: "M4",
    fr: ["FR-REL-02", "FR-REL-03", "FR-REL-04", "FR-REL-06"],
    screens: ["SCR-15"],
    access: allow.roles("admin"),
    params: z.object({ versionId: IdSchema }),
    idempotent: true,
    success: { status: 201, schema: ReleaseRecordSchema },
    errors: ["GATE_BLOCKED", "SEPARATION_OF_DUTIES", "INVALID_TRANSITION", "CAMPAIGN_INACTIVE"],
  },
  {
    operationId: "getReleaseDetail",
    method: "GET",
    path: "/api/releases/:releaseId",
    owner: "M4",
    fr: ["FR-REL-04", "FR-REL-05"],
    screens: ["SCR-16"],
    access: allow.member,
    params: z.object({ releaseId: IdSchema }),
    success: { status: 200, schema: ReleaseRecordSchema },
    errors: [],
  },
  {
    operationId: "downloadReleaseExport",
    method: "GET",
    path: "/api/releases/exports/:token",
    owner: "M4",
    fr: ["FR-REL-05"],
    screens: ["SCR-16"],
    access: allow.signedIn,
    params: z.object({ token: z.string().min(16) }),
    success: { status: 200, schema: null, contentType: "application/octet-stream" },
    errors: [],
  },
]);
