import { expect, it, vi } from "vitest";
import { createMemberService } from "./members.js";
import type { SqlExecutor } from "./authorization.js";

it("AC-ROLE-02.1 refuses removal of the last Admin before writing any changes", async () => {
  const userId = "019abcde-0000-7000-8000-000000000001";
  const campaignId = "019abcde-0000-7000-8000-000000000002";
  const query = vi.fn().mockResolvedValueOnce({ rows: [{ ownerId: userId, status: "active" }] })
    .mockResolvedValueOnce({ rows: [{ orgRole: "member", roles: ["admin"], campaignExists: true }] })
    .mockResolvedValueOnce({ rows: [{ userId, roles: ["admin"] }] })
    .mockResolvedValueOnce({ rows: [] });
  const record = vi.fn();
  const service = createMemberService({ query, transaction: (run) => run({ query } as SqlExecutor) }, record, vi.fn());
  await expect(service.update({ userId, requestId: "request-id" }, campaignId, userId, []))
    .rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  expect(record).not.toHaveBeenCalled();
  expect(query).toHaveBeenCalledTimes(4);
});
