/** The official contract address, copied from every place it is shown. */
import { expect, test } from "@playwright/test";

const CA = "0x0a5b0b1c83841a0dcc91a812b2aeb57472ab0a91";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

for (const [path, selector] of [
  ["/#main", "main .ca"],
  ["/#main", ".footer .ca"],
  ["/router", ".footer .ca"],
  ["/integrations", ".footer .ca"],
  ["/docs", ".footer .ca"],
  ["/docs", "#community .ca"],
]) {
  test(`${path}: ${selector} copies the full address`, async ({ page }) => {
    await page.goto(path);
    const button = page.locator(selector).getByRole("button", { name: "Copy contract address" });
    await button.click();
    await expect(page.locator(selector).getByRole("button")).toHaveText("Copied ✓");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(CA);
    await expect(button).toHaveText("Copy");
  });
}
