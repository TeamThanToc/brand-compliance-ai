import { expect, test } from "@playwright/test";

const origin = process.env.REVIEW_TEST_ORIGIN ?? "http://localhost:5173";

test("AC-REL-01.1 lists approved release candidates and releases an eligible version with manifest and exports", async ({ page }) => {
  await page.goto(origin);
  await page.getByRole("button", { name: /^Chi\b/ }).click();
  await expect(page.getByRole("heading", { name: "Welcome back, Chi" })).toBeVisible();

  await page.goto(`${origin}/campaigns/cmp_q1/assets/ast_103/versions/ver_as103_v1/review`);
  await expect(page.getByRole("heading", { name: /Review AS-103 v1/ })).toBeVisible();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  const approveDialog = page.getByRole("dialog", { name: "Approve version" });
  await expect(approveDialog).toBeVisible();
  await approveDialog.getByRole("button", { name: "Approve version", exact: true }).click();
  await expect(page).toHaveURL(/\/review-queue$/);

  await page.getByRole("button", { name: "Demo controls" }).click();
  await page.getByRole("button", { name: /^An\b/ }).click();
  await expect(page.getByRole("heading", { name: "Welcome back, An" })).toBeVisible();

  await page.goto(`${origin}/releases`);
  await expect(page.getByRole("heading", { name: /Releases/ })).toBeVisible();

  const releaseButton = page.getByRole("button", { name: "Release", exact: true }).first();
  await expect(releaseButton).toBeVisible();
  await releaseButton.click();

  const dialog = page.getByRole("alertdialog", { name: /^Release / });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Release", exact: true }).click();

  await expect(page).toHaveURL(/\/releases\/rel_/);
  await expect(page.getByText("Released & locked")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Manifest" })).toBeVisible();
});
