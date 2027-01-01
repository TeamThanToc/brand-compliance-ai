import { expect, test, type Page } from "@playwright/test";

const origin = process.env.REVIEW_TEST_ORIGIN ?? "http://localhost:5173";
const reviewPath = "/campaigns/cmp_q1/assets/ast_104/versions/ver_as104_v1/review";

async function openMultiPageReview(page: Page) {
  await page.goto(origin);
  await page.getByRole("button", { name: /^Chi\b/ }).click();
  await expect(page.getByRole("heading", { name: "Welcome back, Chi" })).toBeVisible();
  // Before the next page load: a late save of the running prototype would overwrite a change made now.
  await page.addInitScript(() => {
    const key = "bcai.prototype.state.v1";
    const state = JSON.parse(localStorage.getItem(key)!);
    if (state.findings.some((item: { id: string }) => item.id === "shortcut-first-page")) return;
    const finding = state.findings.find((item: { resultId: string }) => item.resultId === "res_103_1_1");
    state.findings.push({ ...finding, id: "shortcut-first-page", resultId: "res_104_1_1" });
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto(origin + reviewPath);
  await expect(page.getByRole("region", { name: /artwork, page 1 of 3/ })).toBeVisible();
}

test("AC-REVIEW-10.1 moves from the page-one finding to the highlighted page-two region", async ({ page }) => {
  await openMultiPageReview(page);
  await page.getByRole("button", { name: /NF-LG-09 Foreign logos/ }).click();
  await page.keyboard.press("j");
  const artwork = page.getByRole("region", { name: /artwork, page 2 of 3/ });
  const evidence = artwork.getByRole("button", { name: /^Evidence: NF-VI-03/ });
  await expect(evidence).toHaveAttribute("aria-pressed", "true");
  await expect(evidence).toBeInViewport();
  await evidence.click();
  await expect(page.getByRole("button", { name: /NF-VI-03 Brand guidelines/ })).toBeFocused();
});

test("AC-REVIEW-10.2 traps keyboard focus in shortcut help and returns it to the trigger", async ({ page }) => {
  await openMultiPageReview(page);
  const trigger = page.getByRole("button", { name: "Keyboard shortcuts" });
  await trigger.focus();
  await page.keyboard.press("?");
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toBeVisible();
  for (let tab = 0; tab < 4; tab++) {
    await page.keyboard.press("Tab");
    await expect(dialog.locator(":focus")).toHaveCount(1);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("AC-REVIEW-10.3 preserves disabled single-key shortcuts after reload", async ({ page }) => {
  await openMultiPageReview(page);
  const trigger = page.getByRole("button", { name: "Keyboard shortcuts" });
  await trigger.click();
  await page.getByRole("switch").uncheck();
  await page.keyboard.press("Escape");
  for (let reloads = 0; reloads < 2; reloads++) {
    for (const key of ["j", "]", "+"]) await page.keyboard.press(key);
    await expect(page.getByRole("region", { name: /artwork, page 1 of 3/ })).toBeVisible();
    await expect(page.getByText("100%", { exact: true })).toBeVisible();
    await expect(page.locator('[data-finding][aria-pressed="true"]')).toHaveCount(0);
    if (reloads === 0) await page.reload();
  }
  await trigger.click();
  await expect(page.getByRole("switch")).not.toBeChecked();
});
