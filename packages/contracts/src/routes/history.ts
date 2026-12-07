// Owner: M4 (Ownership.md). Version history and campaign activity. Every module writes events
// through recordEvent() (FR-HIST-01), which M4 provides in packages/domain and packages/db.
import { z } from "zod";
import { allow, defineRoutes } from "../route.js";
import { AuditOutcomeSchema, IdSchema, IsoUtcSchema } from "../schemas/common.js";
import { AuditEventSchema } from "../schemas/history.js";

export const PagedAuditEventsResponseSchema = z.object({
  items: z.array(AuditEventSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
});

export const historyRoutes = defineRoutes([
  {
    operationId: "listVersionHistory",
    method: "GET",
    path: "/api/versions/:versionId/history",
    owner: "M4",
    fr: ["FR-HIST-02"],
    screens: ["SCR-17"],
    access: allow.member,
    params: z.object({ versionId: IdSchema }),
    success: { status: 200, schema: z.array(AuditEventSchema) },
    errors: [],
  },
  {
    operationId: "listCampaignActivity",
    method: "GET",
    path: "/api/campaigns/:campaignId/activity",
    owner: "M4",
    fr: ["FR-HIST-03"],
    screens: ["SCR-18"],
    access: allow.roles("admin"),
    params: z.object({ campaignId: IdSchema }),
    query: z.object({
      actorId: IdSchema.optional(),
      action: z.string().optional(),
      outcome: AuditOutcomeSchema.optional(),
      assetId: IdSchema.optional(),
      from: IsoUtcSchema.optional(),
      to: IsoUtcSchema.optional(),
      page: z.coerce.number().int().positive().default(1),
      pageSize: z.coerce.number().int().min(10).max(100).default(50),
    }),
    success: { status: 200, schema: PagedAuditEventsResponseSchema },
    errors: [],
  },
]);
