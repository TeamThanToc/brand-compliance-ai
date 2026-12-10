import { expect, it, vi } from "vitest";
import { accessOrigin, deliverAccessLink, type AccessMessage } from "./access-mail.js";

const invitation: AccessMessage = {
  kind: "invitation", id: "example-invite", to: "invitee@example.com", url: "https://example.com/invite/example",
};

it("AC-AUTH-02.2 reports a rejected or timed-out delivery without exposing the link in an error", async () => {
  const reject = vi.fn(async () => { throw new Error("Provider error"); });
  expect(await deliverAccessLink(invitation, reject)).toBe("failed");
  expect(reject).toHaveBeenCalledExactlyOnceWith(invitation);
  expect(await deliverAccessLink(invitation, async () => false)).toBe("failed");
  expect(await deliverAccessLink(invitation, async () => true)).toBe("sent");
  expect(await deliverAccessLink(invitation)).toBe("failed");
});

it("AC-AUTH-04.1 issues links on the configured app origin", () => {
  expect(accessOrigin({ BETTER_AUTH_URL: "https://example.com/api/auth" }, "http://localhost:8787/api/admin/users/user/reset-link"))
    .toBe("https://example.com");
});
