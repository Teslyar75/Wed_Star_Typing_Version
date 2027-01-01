import { expect, test, type Page } from "@playwright/test";
import { skipCrewAsk } from "./helpers";

/**
 * Колёсико доходит до прокрутки с любой точки экрана.
 * Chrome и Edge применяют overscroll-behavior и к блокам, которым самим прокручиваться некуда:
 * стоит задать его вложенной панели — и над ней колёсико молча перестаёт работать.
 */
async function stuck(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out = new Set<string>();
    const scrolls = (e: Element, oy: string) => /auto|scroll/.test(oy) && e.scrollHeight > e.clientHeight + 2;
    for (let i = 0; i < 24; i++) for (let j = 0; j < 16; j++) {
      let trap = "";
      for (let e = document.elementFromPoint(((i + 0.5) * innerWidth) / 24, ((j + 0.5) * innerHeight) / 16); e; e = e.parentElement) {
        const c = getComputedStyle(e);
        if (scrolls(e, c.overflowY)) {
          if (trap) out.add(`${trap} → ${e.className}`);
          break;
        }
        if (!trap && !/visible|clip/.test(c.overflowY) && c.overscrollBehaviorY !== "auto") trap = String(e.className);
      }
    }
    return [...out];
  });
}

test.beforeEach(async ({ page }) => {
  await skipCrewAsk(page);
  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto("/");
});

for (const zone of ["bridge", "languages", "speedread", "lounge", "radio", "comm", "docs", "orion", "shop", "settings"]) {
  test(`колёсико не застревает: ${zone}`, async ({ page }) => {
    await page.locator(`.nav-tab[data-zone="${zone}"]`).first().click();
    await expect(page.locator("main.stage > *").first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(800);
    expect(await stuck(page)).toEqual([]);
  });
}

for (const tab of ["hangar", "lab"]) {
  test(`колёсико не застревает: вкладка игры ${tab}`, async ({ page }) => {
    await page.locator(".brand-title").click();
    await page.keyboard.press("Control+0");
    await page.locator(`.pl-tabs [data-tab="${tab}"]`).click();
    await expect(page.locator(tab === "lab" ? '[data-testid="lab-panel"]' : ".tf-bay")).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(800);
    expect(await stuck(page)).toEqual([]);
  });
}

test("скорочтение: обзор крутится и над карточками тренажёров", async ({ page }) => {
  await page.locator('.nav-tab[data-zone="speedread"]').first().click();
  const box = page.locator(".sr-overview");
  await page.locator(".sr-trainer").first().hover({ timeout: 30_000 });
  await box.evaluate((el) => { el.scrollTop = 0; });
  await page.mouse.wheel(0, 200);
  await expect.poll(() => box.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
});
