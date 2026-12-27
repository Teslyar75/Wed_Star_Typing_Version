import { expect, test, type Page } from "@playwright/test";
import { enrollPilot, skipCrewAsk } from "./helpers";

async function pageOverflow(page: Page) {
  return page.evaluate(() => document.scrollingElement!.scrollHeight - window.innerHeight);
}

test("S3 гость: эфир требует экипаж", async ({ page }) => {
  await skipCrewAsk(page);
  await page.goto("/");
  await page.locator('.nav-tab[data-zone="comm"]').click();
  await expect(page.getByTestId("comm-panel")).toBeVisible();
  await expect(page.getByTestId("comm-status")).toContainText(/экипаж|crew|екіпаж|Crew/i);
  await expect(page.getByTestId("comm-input")).toHaveCount(0);
});

test("S3 два тестовых пилота: отправка, получение, ответ", async ({ page, browser }) => {
  const a = `Ea${Date.now().toString(36).slice(-6)}`;
  const b = `Eb${Date.now().toString(36).slice(-6)}`;
  await enrollPilot(page, a);
  await page.locator('.nav-tab[data-zone="comm"]').click();
  await expect(page.getByTestId("comm-input")).toBeVisible();
  await expect(page.getByTestId("comm-send")).toHaveClass(/hud-btn/);
  await expect(page.getByTestId("comm-link")).toContainText(/на связи|linked|зв/i);
  const ping = `ping-${Date.now().toString(36).slice(-6)}`;
  const pong = `pong-${Date.now().toString(36).slice(-6)}`;
  await page.getByTestId("comm-input").fill(ping);
  await page.getByTestId("comm-send").click();
  await expect(page.getByTestId("comm-msg").filter({ hasText: ping })).toBeVisible();

  const ctx = await browser.newContext();
  const pageB = await ctx.newPage();
  await enrollPilot(pageB, b);
  await pageB.locator('.nav-tab[data-zone="comm"]').click();
  await expect(pageB.getByTestId("comm-msg").filter({ hasText: ping })).toBeVisible({ timeout: 10_000 });
  const incoming = pageB.getByTestId("comm-msg").filter({ hasText: ping });
  await expect(incoming).toHaveAttribute("data-mine", "0");
  await pageB.getByTestId("comm-input").fill(pong);
  await pageB.getByTestId("comm-send").click();
  await expect(pageB.getByTestId("comm-msg").filter({ hasText: pong })).toBeVisible();

  await page.getByTestId("comm-refresh").click();
  await expect(page.getByTestId("comm-msg").filter({ hasText: pong })).toBeVisible({ timeout: 10_000 });
  const reply = page.getByTestId("comm-msg").filter({ hasText: pong });
  await expect(reply).toHaveAttribute("data-mine", "0");
  await page.getByTestId("comm-search").fill(pong);
  await expect(page.getByTestId("comm-msg").filter({ hasText: pong })).toBeVisible();
  await expect(page.getByTestId("comm-msg").filter({ hasText: ping })).toHaveCount(0);
  await expect(page.getByTestId("comm-attach")).toBeVisible();
  await expect(page.getByTestId("comm-export")).toBeVisible();
  await ctx.close();
});

/** Картинка 2×2 PNG. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==", "base64");

test("S3 личный диалог: запрос, картинка, посторонний ничего не видит", async ({ page, browser }) => {
  const id = Date.now().toString(36).slice(-6);
  await enrollPilot(page, `Da${id}`);
  const ctx = await browser.newContext();
  const pageB = await ctx.newPage();
  await enrollPilot(pageB, `Db${id}`);
  await page.locator('.nav-tab[data-zone="comm"]').click();
  await page.getByTestId("comm-tab-dm").click();
  await page.getByTestId("comm-dm-name").fill(`Db${id}`);
  await page.getByTestId("comm-dm-open").click();
  await page.getByTestId("comm-input").fill("секрет");
  await page.getByTestId("comm-send").click();

  await pageB.locator('.nav-tab[data-zone="comm"]').click();
  await pageB.getByTestId("comm-tab-dm").click();
  await pageB.getByTestId("comm-dm").first().click();
  await expect(pageB.getByTestId("comm-request")).toBeVisible();
  await expect(pageB.getByTestId("comm-input")).toHaveCount(0);
  await pageB.getByTestId("comm-accept").click();
  await pageB.getByTestId("comm-file").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: PNG });
  await expect(pageB.getByTestId("comm-tray")).toBeVisible();
  await pageB.getByTestId("comm-send").click();
  const pic = page.getByTestId("comm-pic").locator("img");
  await expect(pic).toBeVisible({ timeout: 10_000 });
  const src = (await pic.getAttribute("src"))!;
  expect((await page.request.get(src)).status()).toBe(200);

  // окно переписки идёт за пилотом по отсекам и не отдаёт клавиши мостику
  await page.getByTestId("comm-pop").click();
  const mini = page.getByTestId("mini-chat");
  for (const zone of ["radio", "docs", "bridge"]) {
    await page.locator(`.nav-tab[data-zone="${zone}"]`).click();
    await expect(mini.getByText("секрет", { exact: true })).toBeVisible();
  }
  await mini.getByTestId("comm-input").click();
  await page.keyboard.type("с мостика");
  await page.keyboard.press("Enter");
  await expect(pageB.getByTestId("comm-msg").filter({ hasText: "с мостика" })).toBeVisible({ timeout: 10_000 });

  const other = await browser.newContext();
  const pageC = await other.newPage();
  await enrollPilot(pageC, `Dc${id}`);
  expect((await pageC.request.get(src)).status()).toBe(404);
  expect((await (await pageC.request.get("/api/comm/state")).json()).dms).toEqual([]);
  await ctx.close();
  await other.close();
});

test("S3 радио-хост не сломан зоной Эфир", async ({ page }) => {
  await skipCrewAsk(page);
  await page.goto("/");
  await expect(page.locator("audio.radio-audio")).toHaveCount(1);
  await page.locator('.nav-tab[data-zone="radio"]').click();
  await expect(page.getByTestId("radio-panel")).toBeVisible();
  await page.locator('.nav-tab[data-zone="comm"]').click();
  await expect(page.getByTestId("comm-panel")).toBeVisible();
  await expect(page.locator("audio.radio-audio")).toHaveCount(1);
});

test("S3 radio WIP: избранное изолировано cookie-пилотом", async ({ page, browser }) => {
  const a = `Ra${Date.now().toString(36).slice(-6)}`;
  await enrollPilot(page, a);
  const put = await page.request.put("/api/radio/favs", {
    data: [{ stationuuid: "sec-a", name: "Secret A", url_resolved: "https://a.example/stream" }],
  });
  expect(put.ok()).toBeTruthy();
  expect((await (await page.request.get("/api/radio/favs")).json())[0].name).toBe("Secret A");

  const ctx = await browser.newContext();
  const pageB = await ctx.newPage();
  const b = `Rb${Date.now().toString(36).slice(-6)}`;
  await enrollPilot(pageB, b);
  expect(await (await pageB.request.get("/api/radio/favs")).json()).toEqual([]);
  await ctx.close();
});

for (const vp of [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
]) {
  test(`S3 эфир без прокрутки страницы ${vp.width}`, async ({ page }) => {
    await skipCrewAsk(page);
    await page.setViewportSize(vp);
    await page.goto("/");
    await page.locator('.nav-tab[data-zone="comm"]').click();
    await expect(page.getByTestId("comm-panel")).toBeVisible();
    expect(await pageOverflow(page)).toBeLessThanOrEqual(1);
  });
}
