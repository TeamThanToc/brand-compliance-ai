import { expect, it, vi } from "vitest";
import { readSessionUser } from "./accounts.js";

const user = { id: "u1", displayName: "Mai", email: "mai@example.com", orgRole: "member", createdAt: "2026-01-01T00:00:00Z" };
function joined(rows: unknown[]) {
  const where = vi.fn(async () => rows);
  const select = vi.fn(() => ({from: () => ({leftJoin: () => ({where})})}));
  return {db: {select} as unknown as Parameters<typeof readSessionUser>[0], select, where};
}
it("AC-AUTH-01.1 keeps signed-in users without membership", async()=>{
  const {db, select} = joined([{user, membership: null}]);
  expect((await readSessionUser(db,user.id)).campaignRoles).toEqual({});
  expect(select).toHaveBeenCalledTimes(1);
});
it("AC-AUTH-01.1 preserves multiple roles across campaigns with a single lookup", async()=>{
  const {db,where} = joined([["a","maker"],["a","checker"],["b","admin"]].map(([campaignId,role])=>({user,membership:{campaignId,role}})));
  expect((await readSessionUser(db,user.id)).campaignRoles).toEqual({a:["maker","checker"],b:["admin"]});
  expect(where).toHaveBeenCalledTimes(1);
});
it("AC-AUTH-01.1 does not fabricate a deleted user",async()=>{
  await expect(readSessionUser(joined([]).db,user.id)).rejects.toMatchObject({code:"NOT_FOUND"});
});
