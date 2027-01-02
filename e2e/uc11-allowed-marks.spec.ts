import { expect, test } from "@playwright/test";

const origin = process.env.REVIEW_TEST_ORIGIN ?? "http://localhost:5173";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

test("AC-CAMP-04.3 a file that is not a picture is refused on its field, and the next Add mark opens empty", async ({ page }) => {
  await page.goto(origin);
  await page.getByRole("button", { name: /^An\b/ }).click();
  await expect(page.getByRole("heading", { name: "Welcome back, An" })).toBeVisible();
  await page.goto(`${origin}/campaigns/cmp_q1/settings`);
  await page.getByRole("tab", { name: /marks/i }).click();
  await page.getByRole("button", { name: "Add mark" }).click();

  const dialog = page.getByRole("dialog", { name: "Add allowed mark" });
  const save = dialog.getByRole("button", { name: "Add mark" });
  await dialog.locator("#m-label").fill("Partner logo");
  await dialog.locator("#m-owner").fill("Fictional partner");
  await dialog.locator("#m-perm").fill("PERM-2027-001");
  await dialog.locator("#m-until").fill("2027-12-31");
  await dialog.getByLabel("social").check();
  await dialog.locator("#m-file").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from("<svg></svg>") });
  await expect(dialog.getByText("Only PNG or JPG is accepted; SVG is refused.")).toBeVisible();
  await expect(save).toBeDisabled();

  await dialog.locator("#m-file").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: PNG });
  await save.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("listitem").filter({ hasText: "Partner logo" })).toBeVisible();

  await page.getByRole("button", { name: "Add mark" }).click();
  await expect(dialog.locator("#m-label")).toHaveValue("");
  await expect(dialog.getByLabel("social")).not.toBeChecked();
  await expect(save).toBeDisabled();
});
