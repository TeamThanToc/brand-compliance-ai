import { describe, expect, it } from "vitest";
import { shouldBlockLeave } from "./leave-guard";

const draft = { pathname: "/campaigns/cmp_q1/assets/ast_1/versions/ver_1/draft" };
const home = { pathname: "/" };

describe("FR-ASSET-02 unsaved submission record is not lost on leaving the draft", () => {
  it("FR-ASSET-02 asks before leaving the draft page with unsaved changes", () => {
    expect(shouldBlockLeave(true, false, draft, home)).toBe(true);
  });

  it("FR-ASSET-02 lets saved drafts, page-started navigations and same-page changes through", () => {
    expect(shouldBlockLeave(false, false, draft, home)).toBe(false);
    expect(shouldBlockLeave(true, true, draft, home)).toBe(false);
    expect(shouldBlockLeave(true, false, draft, { pathname: draft.pathname })).toBe(false);
  });
});
