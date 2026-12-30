/** "Use Triage in your coding tool" on /integrations, in a real browser. */
import { expect, test, type Page } from "@playwright/test";

const section = (page: Page) => page.locator(".ig-tools");
const panel = (page: Page) => section(page).getByRole("tabpanel");
const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

async function makeKey(page: Page): Promise<string> {
  await page.goto("/router");
  await page.locator(".ig-free__btn").click();
  return (await page.locator(".ig-reveal__key code").first().textContent())!;
}
const openIntegrations = (page: Page) => page.locator(".ig-next").getByRole("link").click();

test("a new key can be filled in, hidden by default, and is never kept anywhere", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const leaks: string[] = [];
  let secret = "trg_sk_";
  page.on("request", (r) => {
    if ([r.url(), r.postData() ?? "", JSON.stringify(r.headers())].join(" ").includes(secret)) leaks.push(r.url());
  });
  page.on("console", (m) => m.text().includes(secret) && leaks.push(m.text()));

  secret = await makeKey(page);
  expect(secret).toMatch(/^trg_sk_[0-9a-f]{32}$/);
  await openIntegrations(page);
  await expect(page).toHaveURL(/\/integrations$/);

  // Only offered until it's asked for
  await expect(panel(page)).toContainText("YOUR_TRIAGE_KEY");
  await section(page).getByRole("button", { name: "Fill in my new key" }).click();
  await expect(panel(page)).toContainText(`${secret.slice(0, 11)}••••`);
  expect(await page.content()).not.toContain(secret);

  // Copies in full while hidden
  await panel(page).getByRole("button", { name: "Copy API key" }).click();
  await expect(panel(page).getByText("Copied")).toBeVisible();
  expect(await clipboard(page)).toBe(secret);

  await section(page).getByRole("button", { name: "Show key" }).click();
  await expect(panel(page)).toContainText(secret);
  await section(page).getByRole("button", { name: "Hide key" }).click();
  await expect(section(page).getByRole("button", { name: "Show key" })).toBeVisible();
  expect(await page.content()).not.toContain(secret);

  // A model from the key's stack, in Continue's config
  await section(page).getByLabel("Model ID", { exact: true }).selectOption("lab-c/gift:free");
  await section(page).getByRole("tab", { name: "Continue" }).click();
  await panel(page).getByRole("button", { name: "Copy config.yaml" }).click();
  await expect(panel(page).getByText("Copied")).toBeVisible();
  const yaml = await clipboard(page);
  expect(yaml).toContain(`apiKey: "${secret}"`);
  expect(yaml).toContain('model: "lab-c/gift:free"');

  const kept = await page.evaluate(async () =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href, history.state, window.name, await indexedDB.databases()]),
  );
  expect(kept).not.toContain(secret);
  expect(JSON.stringify(await context.cookies())).not.toContain(secret);
  expect(leaks).toEqual([]);

  // A reload forgets it
  await page.reload();
  await expect(section(page).getByRole("link", { name: "Create a free key" })).toBeVisible();
  await expect(section(page).getByRole("button", { name: "Fill in my new key" })).toHaveCount(0);
});

test("a dismissed or revoked key isn't offered", async ({ page }) => {
  await makeKey(page);
  await page.getByRole("button", { name: "I’ve saved it, dismiss" }).click();
  await openIntegrations(page);
  await expect(section(page).getByRole("link", { name: "Create a free key" })).toBeVisible();

  await makeKey(page);
  const row = page.locator(".ig-keys tbody tr").first();
  await row.getByRole("button", { name: /^Revoke/ }).click();
  await row.getByRole("button", { name: "Confirm revoke" }).click();
  await expect(row).toContainText("Revoked");
  await openIntegrations(page);
  await expect(section(page).getByRole("link", { name: "Create a free key" })).toBeVisible();
});

test("tabs work with the keyboard, and every tab fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/integrations");
  await section(page).getByRole("tab", { name: "Cursor" }).focus();
  for (const name of ["Cline", "Continue", "Cursor"]) {
    await page.keyboard.press("ArrowRight");
    const tab = section(page).getByRole("tab", { name });
    await expect(tab).toBeFocused();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await expect(panel(page)).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  }
  // The guides below keep their own tabs
  await expect(page.getByRole("tablist", { name: "Platform" }).getByRole("tab")).toHaveCount(5);
  await expect(page).toHaveURL(/\/integrations$/);
});
