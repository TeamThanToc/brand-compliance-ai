// Owner: Leader (Ownership.md). The artwork frame never waits without a way out (FR-ASSET-06): a file that fails or
// stalls says so and can be loaded again. Found in the UAT of 1 January 2027: one file stalled for 95 seconds.
import { expect, test, type Page } from "@playwright/test";

const versionPath = "/campaigns/cmp_q1/assets/ast_104/versions/ver_as104_v1/review";
const artwork = /\/samples\/[^/]+\.pdf/;

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /^Chi\b/ }).click();
  await expect(page.getByRole("heading", { name: "Welcome back, Chi" })).toBeVisible();
}

test("AC-ASSET-06.3 a file that fails to load says so, and Load again shows it", async ({ page }) => {
  await signIn(page);
  let reads = 0;
  await page.route(artwork, (route) => (++reads === 1 ? route.fulfill({ status: 500, body: "{}" }) : route.continue()));
  await page.goto(versionPath);
  const frame = page.getByRole("region", { name: /artwork, page/ });
  await expect(frame.getByRole("alert")).toContainText("The artwork could not be loaded.");
  await frame.getByRole("button", { name: "Load again" }).click();
  await expect(frame.locator("canvas")).toBeVisible({ timeout: 15_000 });
  await expect(frame.getByRole("alert")).toHaveCount(0);
});

test("AC-ASSET-06.3 a file that stalls offers to load again while it keeps waiting", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page);
  await page.route(artwork, () => undefined); // never answered
  await page.goto(versionPath);
  const frame = page.getByRole("region", { name: /artwork, page/ });
  await expect(frame.getByText("Loading artwork…")).toBeVisible();
  await expect(frame.getByText("This is taking longer than usual.")).toBeVisible({ timeout: 20_000 });
  await expect(frame.getByRole("button", { name: "Load again" })).toBeEnabled();
});
