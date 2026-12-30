import { expect, test, type Page } from "@playwright/test";
import { skipCrewAsk } from "./helpers";

async function start(page: Page, skin: string, size: { width: number; height: number }, open = true) {
  await skipCrewAsk(page);
  await page.addInitScript(([s, o]) => {
    localStorage.setItem("st_skin", s!);
    localStorage.setItem("st_nav_open", o!);
  }, [skin, open ? "1" : "0"]);
  await page.setViewportSize(size);
  await page.goto("/");
}

test("магазин: витрина, страница приложения с QR-кодом и возврат", async ({ page }) => {
  await start(page, "spaceship", { width: 1366, height: 768 });
  await page.locator('.nav-tab[data-zone="shop"]').click();
  await expect(page.locator("[data-shop-app]")).toHaveCount(4);
  await page.locator('[data-shop-app="radio"] .shop-keys button').first().click();
  await expect(page.locator(".shop-get .phone-qr")).toBeVisible();
  expect(await page.locator(".shop-shots img").first().evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(468);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-shop-app]")).toHaveCount(4);
});

/* spaceship — меню сверху, neon_city — снизу, bathyscaphe — столбцом слева */
for (const [skin, axis, size] of [
  ["spaceship", "scrollLeft", { width: 900, height: 700 }],
  ["neon_city", "scrollLeft", { width: 900, height: 700 }],
  ["bathyscaphe", "scrollTop", { width: 1100, height: 330 }],
] as const) {
  test(`меню отсеков длиннее экрана крутится колесом: ${skin}`, async ({ page }) => {
    await start(page, skin, size);
    const nav = page.locator("nav.top-nav");
    await expect(nav).toHaveAttribute("data-more", "end");
    await nav.hover();
    await page.mouse.wheel(0, 3000);
    await expect.poll(() => nav.evaluate((el, a) => el[a], axis)).toBeGreaterThan(40);
    await expect(nav).toHaveAttribute("data-more", "start");
    await expect(page.locator('.nav-tab[data-zone="settings"]')).toBeInViewport({ ratio: 0.9 });
    await page.mouse.wheel(0, -3000);
    await expect(page.locator('.nav-tab[data-zone="bridge"]')).toBeInViewport({ ratio: 0.9 });
  });
}
