import { expect, test } from "@playwright/test";

const origin = process.env.REVIEW_TEST_ORIGIN ?? "http://localhost:5173";

test("AC-SCORE-06.1 displays explained check scores, bands, findings, and frozen record on the version page", async ({ page }) => {
  await page.goto(origin);
  await page.getByRole("button", { name: /^Mai\b/ }).click();
  await expect(page.getByRole("heading", { name: "Welcome back, Mai" })).toBeVisible();

  await page.goto(`${origin}/campaigns/cmp_q1/assets/ast_103/versions/ver_as103_v1`);
  await expect(page.getByRole("heading", { name: /AS-103 v1/ })).toBeVisible();
  await expect(page.getByText("Channel: social")).toBeVisible();
  await expect(page.getByRole("region", { name: "01 Foreign logos" })).toBeVisible();
  await expect(page.getByRole("region", { name: "02 Brand guidelines" })).toBeVisible();
  await expect(page.getByRole("region", { name: "03 MAS FSG-03" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Submission record (frozen at Submit)" })).toBeVisible();

  await page.getByRole("link", { name: "History", exact: true }).click();
  await expect(page).toHaveURL(/\/history$/);
});
