import { expect, test } from "@playwright/test";

const origin = process.env.REVIEW_TEST_ORIGIN ?? "http://localhost:5173";

test("AC-ASSET-01.2 refuses a PDF renamed to .png before it is sent, and says why", async ({ page }) => {
  await page.goto(origin);
  await page.getByRole("button", { name: /^Mai\b/ }).click();
  await expect(page.getByRole("heading", { name: "Welcome back, Mai" })).toBeVisible();
  await page.goto(`${origin}/campaigns/cmp_q1/assets/ast_101/upload`);
  await expect(page.getByRole("heading", { name: /Upload v4 for AS-101/ })).toBeVisible();
  await page.locator("input[type=file]").setInputFiles({ name: "poster.png", mimeType: "image/png", buffer: Buffer.from("%PDF-1.7 not an image") });
  await expect(page.getByText(/its name does not match its contents/)).toBeVisible();
  await expect(page.getByText("File passed the browser checks")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Upload & create draft" })).toBeDisabled();
});

test("AC-ASSET-02.1 prepares a draft with submission record and submits for scoring", async ({ page }) => {
  await page.goto(origin);
  await page.getByRole("button", { name: /^Mai\b/ }).click();
  await expect(page.getByRole("heading", { name: "Welcome back, Mai" })).toBeVisible();

  await page.goto(`${origin}/campaigns/cmp_q1/assets/ast_101`);
  await page.getByRole("link", { name: "Upload new version" }).click();
  await expect(page.getByRole("heading", { name: /Upload v4 for AS-101/ })).toBeVisible();

  await page.getByRole("combobox").selectOption("artwork-pass");
  await page.getByRole("button", { name: "Upload & create draft" }).click();
  await expect(page).toHaveURL(/\/draft$/);
  await expect(page.getByRole("heading", { name: /AS-101 v4/ })).toBeVisible();

  await page.locator("#rec-channel").selectOption("social");
  await page.locator("#rec-intent").selectOption("brand_identity");
  await page.locator("#rec-caption").fill("Nera SG Q1 wealth awareness campaign artwork.");
  await page.getByRole("button", { name: "Save record" }).click();
  await expect(page.getByText("All changes saved.")).toBeVisible();

  await page.getByRole("button", { name: "Submit for scoring" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Submit for scoring" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Submit", exact: true }).click();

  await expect(page).not.toHaveURL(/\/draft$/);
  await expect(page.getByRole("heading", { name: /AS-101 v4/ })).toBeVisible();
  await expect(page.getByText("Channel: social")).toBeVisible();
});
