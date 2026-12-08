import { expect, test } from "@playwright/test";

const origin = process.env.REVIEW_TEST_ORIGIN ?? "http://localhost:5173";
const asset = "/campaigns/cmp_q1/assets/ast_102";
const version = asset + "/versions/ver_as102_v2";
const reason = "Please add the source reference to the claim in the footer.";

test("AC-REVIEW-05.1 preserves rejected v2 and lets the notified Maker upload v3", async ({ page }) => {
  await page.goto(origin);
  await page.getByRole("button", { name: /^Chi\b/ }).click();
  await expect(page.getByRole("heading", { name: "Welcome back, Chi" })).toBeVisible();
  await page.goto(origin + version + "/review");
  await page.getByRole("button", { name: "Reject", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Reject version" });
  await dialog.getByRole("textbox", { name: "Comment" }).fill(reason);
  await dialog.getByRole("button", { name: "Reject version" }).click();
  await expect(page).toHaveURL(/\/review-queue$/);

  await page.getByRole("button", { name: "Demo controls" }).click();
  await page.getByRole("button", { name: /^Mai\b/ }).click();
  await expect(page.getByRole("heading", { name: "Welcome back, Mai" })).toBeVisible();
  await page.goto(origin + "/notifications");
  await expect(page.getByText(reason, { exact: false }).first()).toBeVisible();

  await page.goto(origin + asset);
  await page.getByRole("link", { name: "Upload new version" }).click();
  await expect(page.getByRole("heading", { name: /Upload v3 for AS-102/ })).toBeVisible();
  await page.getByRole("combobox").selectOption("artwork-pass");
  await page.getByRole("button", { name: "Upload & create draft" }).click();
  await expect(page).toHaveURL(/\/draft$/);

  await page.goto(origin + version + "/review");
  await expect(page.getByRole("heading", { name: /Review AS-102 v2/ })).toBeVisible();
  await expect(page.getByText(reason, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toBeDisabled();
});
