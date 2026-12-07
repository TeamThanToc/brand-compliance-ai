// Owner: M5 (Ownership.md). In-app notifications (FR-NOTIF, Data.md §3.5).
// Moved from fixtures/schemas at Stage 5; this package is the API contract.
import { z } from "zod";
import { EmailStatusSchema, IsoUtcSchema, NotificationKindSchema } from "./common.js";

export const NotificationSchema = z.object({
  id: z.string(),
  userId: z.string(),
  kind: NotificationKindSchema,
  title: z.string(),
  message: z.string(),
  targetUrl: z.string(),
  versionId: z.string(),
  createdAt: IsoUtcSchema,
  readAt: IsoUtcSchema.nullable(),
  emailStatus: EmailStatusSchema,
});
export type Notification = z.infer<typeof NotificationSchema>;
