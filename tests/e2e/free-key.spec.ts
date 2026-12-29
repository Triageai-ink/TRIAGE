/** Making a free key on /router with no wallet, in a real browser. */
import { expect, test, type Page } from "@playwright/test";

const createButton = (page: Page) => page.locator("button.ig-create");
const isCreate = (r: { url(): string; method(): string }) => r.method() === "POST" && new URL(r.url()).pathname === "/api/v1/keys";

async function pickFreeModels(page: Page) {
  await page.goto("/router");
  await page.getByRole("button", { name: "Free Tier" }).click();
  await expect(createButton(page)).toHaveText("Create Free Unified Key");
}

test("no wallet and no name: one click makes, reveals and lists a free key", async ({ page, context, browser }) => {
  await pickFreeModels(page);
  await expect(page.getByLabel("Key name")).toHaveValue("");

  const answered = page.waitForResponse((r) => isCreate(r.request()));
  await createButton(page).click();
  const res = await answered;
  expect(res.status()).toBe(201);
  const { key, secret } = await res.json();
  expect(secret).toMatch(/^trg_sk_[0-9a-f]{32}$/);
  expect(key).toMatchObject({ name: "Coding Free Stack", spendCapUsd: 0 });

  await expect(page.locator(".ig-reveal")).toContainText(secret);
  const row = page.locator(".ig-keys tbody tr").filter({ hasText: "Coding Free Stack" });
  await expect(row).toContainText(key.prefix);
  await expect(row).toContainText("Free key");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const cookie = (await context.cookies()).find((c) => c.name === "triage_browser");
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax" });

  // Still there after a reload, without the full key, and it can be revoked
  await page.reload();
  await expect(row).toHaveCount(1);
  expect(await page.content()).not.toContain(secret);
  await row.getByRole("button", { name: "Revoke Coding Free Stack" }).click();
  await row.getByRole("button", { name: "Confirm revoke" }).click();
  await expect(row).toContainText("Revoked");

  // Another browser sees none of it
  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto("/router");
  await expect(stranger.locator(".ig-keys__empty")).toHaveText("No keys yet. Create one above.");
});

test("a second key without a name gets the next one, and a taken name is explained", async ({ page }) => {
  await pickFreeModels(page);
  const rows = page.locator(".ig-keys tbody tr");
  await createButton(page).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Coding Free Stack");
  await createButton(page).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Coding Free Stack 2");
  await page.getByLabel("Key name").fill("coding free stack");
  await createButton(page).click();
  await expect(page.locator(".ig-error")).toHaveText("You already have an active key with this name.");
});

test("a stack with a paid model asks for a wallet and sends nothing", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (r) => isCreate(r) && sent.push(r.url()));
  await page.goto("/router");
  await expect(createButton(page)).toHaveText(/^Connect Wallet & Pay \$\d+\.\d+ USDC$/);
  await createButton(page).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(sent).toEqual([]);
});

test("one click makes a free key while paid models are selected, with a test command", async ({ page }) => {
  const sent: Record<string, unknown>[] = [];
  page.on("request", (r) => isCreate(r) && sent.push(r.postDataJSON()));
  await page.goto("/router");
  // The paid checkout is up, and stays as it was
  await expect(createButton(page)).toHaveText(/^Connect Wallet & Pay \$\d+\.\d+ USDC$/);
  await expect(page.locator(".ig-pay__total")).toContainText("$");
  await expect(page.locator(".ig-free-alt")).toBeEnabled();

  await page.locator(".ig-free__btn").click();
  const reveal = page.locator(".ig-reveal");
  await expect(reveal).toBeInViewport();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const secret = (await reveal.locator(".ig-reveal__key code").textContent())!;
  expect(secret).toMatch(/^trg_sk_[0-9a-f]{32}$/);
  const command = reveal.locator("pre");
  await expect(command).toContainText("https://www.triageai.ink/api/v1/chat/completions");
  await expect(command).toContainText(`Authorization: Bearer ${secret}`);
  await expect(command).toContainText('"model": "auto"');
  await expect(reveal.locator(".ig-reveal__note")).toContainText('-H "X-Triage-Fallback: false"');
  await expect(reveal.getByRole("button", { name: "Copy test command" })).toBeVisible();

  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ job: "coding", filters: ["free"], routingMode: "preselected" });
  expect((sent[0].selectedModels as string[]).sort()).toEqual(["lab-c/gift:free", "lab-d/present:free"]);
  await expect(page.locator(".ig-keys tbody tr")).toContainText("Free key");
  await expect(createButton(page)).toHaveText(/^Connect Wallet & Pay/);

  // The one next to the price does the same
  await page.locator(".ig-free-alt").click();
  await expect(page.locator(".ig-keys tbody tr")).toHaveCount(2);
  await expect(reveal).toBeInViewport();
});

test("the wallet dialog lists only the six real wallets", async ({ page }) => {
  await page.goto("/router");
  await page.locator(".nav .wl-btn").click();
  await expect(page.getByRole("dialog").locator(".wl-option__name")).toHaveText(["MetaMask", "Rabby", "Coinbase Wallet", "Phantom", "Rainbow", "Brave Wallet"]);
});
