import { expect, test } from "@playwright/test";

const origin = process.env.REVIEW_TEST_ORIGIN ?? "http://localhost:5173";

test("AC-ASSET-05.3 after a discard the asset page opens, with the button to upload the next version", async ({ page }) => {
  await page.goto(origin);
  await page.getByRole("button", { name: /^Mai\b/ }).click();
  await expect(page.getByRole("heading", { name: "Welcome back, Mai" })).toBeVisible();
  await page.goto(`${origin}/campaigns/cmp_q1/assets/ast_101/upload`);
  await page.getByRole("combobox").selectOption("artwork-pass");
  await page.getByRole("button", { name: "Upload & create draft" }).click();
  await expect(page).toHaveURL(/\/draft$/);

  await page.getByRole("button", { name: "Discard draft" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.locator("#discard-reason").fill("Wrong file");
  await dialog.getByRole("button", { name: "Discard draft" }).click();

  await expect(page.getByText(/AS-101 v4 discarded/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Upload new version" })).toBeVisible();
  await expect(page).toHaveURL(/\/assets\/ast_101$/);
});
