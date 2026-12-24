import { expect, test } from "@playwright/test";
import { openEnglish, skipCrewAsk } from "./helpers";

test("scanner visual parity", async ({ page }) => {
  await skipCrewAsk(page);
  await page.goto("/");
  await openEnglish(page);
  
  // Сканер на одном экране с наборами (отдельной вкладки больше нет)
  await page.locator('[data-lang-group="words"]').click();
  await page.locator('[data-en-nav="sets"]').click();
  await expect(page.locator(".en-scanner")).toBeVisible();
  
  // Debug: dump the innerHTML of .en-scanner
  const scannerHTML = await page.locator(".en-scanner").innerHTML();
  console.log("Scanner innerHTML:", scannerHTML.substring(0, 2000));
  
  // Wait for scanner content to render (empty state or loaded)
  await page.waitForSelector(".en-sc-empty, .en-sc-body", { timeout: 15000 });
  
  // Check which state we're in
  const emptyState = page.locator(".en-sc-empty");
  const loadedContent = page.locator(".en-sc-body");
  const hasEmpty = await emptyState.isVisible().catch(() => false);
  const hasLoaded = await loadedContent.isVisible().catch(() => false);
  
  console.log("Empty state visible:", hasEmpty);
  console.log("Loaded content visible:", hasLoaded);
  
  if (hasEmpty) {
    // Type a word and submit
    await page.locator(".en-sc-empty-input").fill("hello");
    await page.locator(".en-sc-empty .en-sm-cta-btn").click();
    await expect(loadedContent).toBeVisible({ timeout: 15000 });
    console.log("Loaded content now visible");
  }
  
  // Verify loaded content is visible
  await expect(loadedContent).toBeVisible({ timeout: 15000 });
  
  // Take screenshots matching reference
  await page.screenshot({ path: "test-results/scanner-full.png", fullPage: true });
  
  // Test focus mode - click on the scanner body first to ensure focus
  await loadedContent.click();
  await page.keyboard.press("O");
  await expect(page.locator("body.en-sc-focus")).toBeVisible({ timeout: 5000 });
  await page.screenshot({ path: "test-results/scanner-focus.png", fullPage: true });
  
  // Exit focus
  await page.keyboard.press("Escape");
  await expect(page.locator("body.en-sc-focus")).toHaveCount(0);
});