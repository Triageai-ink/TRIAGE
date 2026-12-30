/** Sharing a stack from /router and opening the link, in a real browser. */
import { expect, test, type Page } from "@playwright/test";

const encode = (text: string) => Buffer.from(text).toString("base64url");
const chips = (page: Page) => page.locator(".ig-picked__chip");
const pressed = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const note = (page: Page) => page.locator(".ig-build__editing");
/** Requests that make a key or pay. Opening a link must send none. */
function writes(page: Page) {
  const sent: string[] = [];
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (r.method() !== "GET" && path !== "/api/v1/router/recommend") sent.push(`${r.method()} ${path}`);
  });
  return sent;
}

test("a shared stack opens the same for someone else, on a phone, and makes a free key only on click", async ({ page, context, browser }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/router");
  await pressed(page, "AI Agents").click();
  await pressed(page, "Free Tier").click();
  await page.getByText("Preselected Stack").click();
  // Pick by hand, in an order that isn't the ranking's
  await expect(chips(page)).toHaveCount(2);
  const [first, second] = await chips(page).evaluateAll((els) => els.map((e) => e.firstChild!.textContent!));
  await page.getByRole("button", { name: `Remove ${first}` }).click();
  await page.getByRole("checkbox").and(page.locator(":not(:checked)")).click();
  await expect(chips(page)).toHaveText([`${second}×`, `${first}×`]);

  await page.getByRole("button", { name: "Share stack" }).click();
  await page.getByRole("button", { name: "Copy stack link" }).click();
  await expect(page.getByText("Link copied")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/^https:\/\/www\.triageai\.ink\/router\?stack=[\w-]+$/);

  const visitor = await (await browser.newContext()).newPage();
  const sent = writes(visitor);
  await visitor.goto(`/router${new URL(link).search}`);
  await expect(note(visitor)).toHaveText("Stack shared via link. Review and create your key.");
  await expect(chips(visitor)).toHaveText([`${second}×`, `${first}×`]);
  await expect(pressed(visitor, "AI Agents")).toHaveAttribute("aria-pressed", "true");
  await expect(pressed(visitor, "Free Tier")).toHaveAttribute("aria-pressed", "true");
  await expect(visitor.getByRole("radio", { name: /Preselected Stack/ })).toBeChecked();
  const create = visitor.locator("button.ig-create");
  await expect(create).toHaveText("Create Free Unified Key");
  await visitor.waitForLoadState("networkidle");
  expect(sent).toEqual([]);

  const made = visitor.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/api/v1/keys"));
  await create.click();
  expect((await made).postDataJSON()).toMatchObject({ job: "agents", filters: ["free"], routingMode: "preselected" });
  await expect(visitor.locator(".ig-reveal")).toBeVisible();
});

test("a paid model outside the shared priorities is still priced, and nothing is paid", async ({ page }) => {
  const sent = writes(page);
  await page.goto(`/router?stack=${encode("1|p|coding|free|lab-a/smart,lab-c/gift:free")}`);
  await expect(chips(page)).toHaveCount(2);
  await expect(page.locator("button.ig-create")).toHaveText("Connect Wallet & Pay $3.30 USDC");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sent).toEqual([]);
});

test("unknown models are skipped and counted", async ({ page }) => {
  await page.goto(`/router?stack=${encode("1|p|coding||gone/model,lab-b/strong,not a model")}`);
  await expect(note(page)).toContainText("2 models were skipped: unknown or no longer available.");
  await expect(chips(page)).toHaveText(["lab-b/strong×"]);
});

test("broken links load the normal page", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (e) => errors.push(e));
  for (const value of ["", "%E0%A4%A", "<script>alert(1)</script>", "A".repeat(4000)]) {
    await page.goto(`/router?stack=${value}`);
    await expect(note(page)).toContainText("This stack link is broken or incomplete");
    await expect(page.locator("button.ig-create")).toHaveText(/^Connect Wallet & Pay/);
  }
  expect(errors).toEqual([]);
});

test("Auto Route is shared too, and a typed description never is", async ({ page }) => {
  await page.goto("/router");
  await pressed(page, "Cheaper").click();
  await page.getByLabel("Or describe what you’re building").fill("my secret plan");
  await page.getByRole("button", { name: "Share stack" }).click();
  await expect(page.locator(".ig-share")).toContainText("Your own description isn’t included");
  const link = (await page.locator(".ig-share code").textContent())!;
  expect(Buffer.from(new URL(link).searchParams.get("stack")!, "base64url").toString()).toBe("1|a|custom|cheaper|");

  await page.goto(`/router${new URL(link).search}`);
  await expect(note(page)).toContainText("Stack shared via link.");
  await expect(page.getByRole("radio", { name: /Auto Route/ })).toBeChecked();
  await expect(pressed(page, "Cheaper")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Or describe what you’re building")).toHaveValue("");
});

test("without a link there is no note", async ({ page }) => {
  await page.goto("/router");
  await expect(page.getByRole("button", { name: "Share stack" })).toBeEnabled();
  await expect(note(page)).toHaveCount(0);
});
