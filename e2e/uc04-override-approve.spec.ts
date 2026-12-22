import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import type { AssetVersion, CheckResult, Finding } from "../packages/contracts/src/index.js";

const reviewPath = "/campaigns/cmp_q1/assets/ast_104/versions/ver_as104_v1/review";
const origin = process.env.REVIEW_TEST_ORIGIN ?? "http://localhost:5173";
const caption = "<script>review fixture caption</script>";
const quote = "Inspect the mark on each relevant artwork page.";
const naReason = "No product, rate or claim (brand identity)";

type FixtureState = {
  versions: AssetVersion[];
  results: CheckResult[];
  findings: Finding[];
};

async function openReview(page: Page, scenario: "fail" | "manual") {
  await page.goto(origin);
  await page.getByRole("button", { name: /^Chi\b/ }).click();
  await expect(page.getByRole("heading", { name: "Welcome back, Chi" })).toBeVisible();

  // The prototype saves its own state while it runs, which could overwrite an edit made in the open page.
  // The edit is applied by an init script instead, before the app starts on the next page load.
  await page.addInitScript(({ scenario, caption, quote }) => {
    const key = "bcai.prototype.state.v1";
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const state = JSON.parse(raw) as FixtureState;
    if (state.findings.some((f) => f.id.startsWith("review-"))) return; // already applied on this page load chain
    const version = state.versions.find((v) => v.id === "ver_as104_v1")!;
    version.caption = caption;
    const logo = state.results.find((r) => r.id === "res_104_1_1")!;
    const template = state.findings.find((f) => f.resultId === "res_103_1_1")!;
    if (scenario === "fail") {
      logo.band = "fail";
      logo.finalScore = 24;
      state.findings.push({ ...template, id: "review-fail", resultId: logo.id, quote });
    } else {
      for (const id of ["review-manual-a", "review-manual-b"]) {
        state.findings.push({
          ...template,
          id,
          resultId: logo.id,
          kind: "manual_check",
          evidence: id === "review-manual-a" ? "Verify brand clearance" : "Verify minimum logo size",
        });
      }
    }
    localStorage.setItem(key, JSON.stringify(state));
  }, { scenario, caption, quote });
  await page.goto(origin + reviewPath);
  await expect(page.getByRole("heading", { name: /Review AS-104 v1/ })).toBeVisible();
}

test("AC-REVIEW-02.1 shows the failed check with its quoted rule and artwork region, and explains N/A", async ({ page }) => {
  await openReview(page, "fail");
  const logo = page.getByRole("region", { name: /^01 / });
  await expect(logo.getByText("Band FAIL", { exact: true }).first()).toBeVisible();
  await expect(logo.getByText(quote, { exact: false })).toBeVisible();
  // Evidence boxes appear once the page is drawn (bug report Bug 3); drawing a PDF is slower under parallel load.
  await expect(page.getByText("Loading artwork…")).toHaveCount(0, { timeout: 15_000 });
  const region = page.getByRole("button", { name: /^Evidence: NF-LG-09/ });
  await expect(region).toBeVisible();
  await expect(page.getByRole("button", { name: /NF-LG-09.*page 1.*x 74%/i })).toBeVisible();
  const mas = page.getByRole("region", { name: /^03 / });
  await expect(mas.getByText(`Not applicable: ${naReason}`)).toBeVisible();
  await expect(mas.getByRole("button", { name: "Confirm N/A", exact: true })).toBeEnabled();
});

test("AC-REVIEW-02.2 renders a caption containing script markup literally", async ({ page }) => {
  await openReview(page, "manual");
  await expect(page.getByText(caption, { exact: true })).toBeVisible();
  await expect(page.locator("script").filter({ hasText: "review fixture caption" })).toHaveCount(0);
});

test("AC-REVIEW-02.3 provides keyboard access and has no serious or critical axe violations in the review workspace", async ({ page }) => {
  await openReview(page, "manual");
  const issues = (await new AxeBuilder({ page }).include("#main").analyze()).violations;
  expect(issues.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);

  const readinessJump = page.getByRole("button", { name: "Confirm N/A 03" });
  await readinessJump.focus();
  await page.keyboard.press("Enter");
  const confirm = page.getByRole("button", { name: "Confirm N/A", exact: true });
  await expect(confirm).toBeFocused();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Confirm N/A" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(confirm).toBeFocused();

  const manualJump = page.getByRole("button", { name: "Manual check", exact: true }).first();
  await manualJump.focus();
  await page.keyboard.press("Enter");
  const firstManual = page.getByRole("checkbox", { name: /verify brand clearance/i });
  await expect(firstManual).toBeFocused();
  await page.keyboard.press("Space");
  await expect(firstManual).toBeChecked();
});

test("AC-REVIEW-02.4 enables Approve after N/A confirmation and both manual checks", async ({ page }) => {
  await openReview(page, "manual");
  const approve = page.getByRole("button", { name: "Approve", exact: true });
  await expect(approve).toBeDisabled();
  await expect(page.getByText("3 blockers before Approve:")).toBeVisible();
  await expect(page.getByText("Resolve the blockers first", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Confirm N/A", exact: true }).click();
  await page.getByRole("dialog", { name: "Confirm N/A" }).getByRole("button", { name: "Confirm N/A" }).click();
  await expect(page.getByText("2 blockers before Approve:")).toBeVisible();
  await page.getByRole("checkbox", { name: /verify brand clearance/i }).check();
  await expect(approve).toBeDisabled();
  await page.getByRole("checkbox", { name: /verify minimum logo size/i }).check();
  await expect(page.getByText("Ready to approve")).toBeVisible();
  await expect(approve).toBeEnabled();
});
