import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const origin = process.env.REVIEW_TEST_ORIGIN ?? "http://localhost:5173";

test("NFR-A11Y-01 the header and the AI usage page have no serious or critical axe violations", async ({ page }) => {
  await page.goto(origin);
  await page.getByRole("button", { name: /^Olivia\b/ }).click();
  await expect(page.getByRole("heading", { name: "Welcome back, Olivia" })).toBeVisible();
  await page.goto(`${origin}/admin/ai-usage`);
  await expect(page.getByRole("progressbar", { name: "Daily AI calls" })).toBeVisible();
  const issues = (await new AxeBuilder({ page }).analyze()).violations;
  expect(issues.filter(({ impact }) => impact === "serious" || impact === "critical").map((v) => [v.id, v.nodes.map((n) => n.html.slice(0, 160))])).toEqual([]);
});

test("robots.txt is a text file that keeps search engines out", async ({ request }) => {
  const answer = await request.get(`${origin}/robots.txt`);
  expect(answer.headers()["content-type"]).toContain("text/plain");
  expect(await answer.text()).toBe("User-agent: *\nDisallow: /\n");
});
