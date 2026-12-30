/** "Why this model?" on /router, in a real browser. */
import { expect, test } from "@playwright/test";

test("is closed at first, opens by keyboard, and follows the job and priorities", async ({ page }) => {
  await page.goto("/router");
  const row = page.locator(".ig-model").filter({ hasText: "lab-a/smart" });
  const why = row.locator(".ig-why__list");
  await expect(page.locator(".ig-why")).toHaveCount(4);
  await expect(page.locator(".ig-why[open]")).toHaveCount(0);
  await expect(why).toBeHidden();

  await row.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(why).toBeVisible();
  await expect(why).toContainText("of 4 for Coding");
  await expect(why).toContainText("Price: $3.00 / 1M input tokens, $3.00 / 1M output tokens");
  await expect(why).toContainText("Context: 200K tokens");

  // Still open, with new reasons
  await page.getByRole("button", { name: "Cheaper" }).click();
  await expect(why).toContainText("for Coding with your “Cheaper” priority");
  await expect(why).toContainText("(#3 of 4 on price)");
  await page.getByRole("button", { name: "AI Agents" }).click();
  await expect(why).toContainText("Matches your job: AI Agents");
  await expect(why).not.toContainText("Coding");

  await row.locator("summary").focus();
  await page.keyboard.press("Space");
  await expect(why).toBeHidden();
});

test("opening it doesn't change the stack, and it fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/router");
  await page.getByText("Preselected Stack").click();
  const row = page.locator(".ig-model").filter({ hasText: "lab-b/strong" });
  const box = row.getByRole("checkbox");
  const before = await box.isChecked();
  await row.locator("summary").click();
  await row.locator(".ig-why__list").click();
  await expect(row.locator(".ig-why__list")).toBeVisible();
  expect(await box.isChecked()).toBe(before);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  // The rest of the row still picks the model
  await row.locator(".ig-model__name").click();
  await expect(box).toBeChecked({ checked: !before });
});
