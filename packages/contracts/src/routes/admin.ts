// Owner: M6 (Ownership.md). Org admin screens: users and AI usage.
import { z } from "zod";
import { allow, defineRoutes } from "../route.js";
import { UserSchema } from "../schemas/auth.js";
import { AiUsageStatusResponseSchema } from "../schemas/admin.js";

export const adminRoutes = defineRoutes([
  {
    operationId: "listUsers",
    method: "GET",
    path: "/api/admin/users",
    owner: "M6",
    fr: ["FR-AUTH-04"],
    screens: ["SCR-25"],
    access: allow.orgAdmin,
    success: { status: 200, schema: z.array(UserSchema) },
    errors: [],
  },
  {
    operationId: "getAiUsageStatus",
    method: "GET",
    path: "/api/admin/ai-usage",
    owner: "M6",
    fr: ["FR-OPS-03"],
    screens: ["SCR-24"],
    access: allow.orgAdmin,
    success: { status: 200, schema: AiUsageStatusResponseSchema },
    errors: [],
  },
]);
