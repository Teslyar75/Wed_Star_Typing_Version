import { expect, test, type Page } from "@playwright/test";
import { enrollPilot } from "./helpers";

/** Набрать в портале n слов, читая их с экрана. */
async function typeWords(page: Page, n: number) {
  for (let i = 0; i < n; i++) {
    const w = (await page.locator(".zen-word.active").textContent()) ?? "";
    await page.keyboard.type(`${w} `, { delay: 15 });
  }
}

test("Ctrl+M: портал сразу готов к набору, без окон браузера и во весь экран", async ({ page }) => {
  const dialogs: string[] = [];
  page.on("dialog", (d) => { dialogs.push(d.message()); void d.dismiss(); });
  await page.addInitScript(() => {
    const w = window as unknown as { kbd: string[] };
    w.kbd = [];
    const k = (navigator as unknown as { keyboard?: { lock: (c?: string[]) => Promise<void>; unlock: () => void } }).keyboard;
    if (!k) return;
    const lock = k.lock.bind(k), unlock = k.unlock.bind(k);
    k.lock = (c) => { w.kbd.push("lock"); return lock(c); };
    k.unlock = () => { w.kbd.push("unlock"); unlock(); };
  });
  const full = () => page.evaluate(() => !!document.fullscreenElement);
  const kbd = () => page.evaluate(() => (window as unknown as { kbd: string[] }).kbd.at(-1));

  await enrollPilot(page, `PT${Date.now().toString(36).slice(-6)}`);
  await page.getByRole("tab", { name: /Мостик|Bridge|Місток|Brücke/ }).click();
  await page.getByLabel("typing").focus();

  await page.keyboard.press("Control+m");
  await expect(page.locator(".zen-root")).toBeVisible();
  await page.waitForTimeout(1500);
  expect(dialogs).toEqual([]);
  await expect.poll(full).toBe(true);
  await expect.poll(kbd).toBe("lock");

  // чужая раскладка: буква видна как ошибка, портал подсказывает
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "п", code: "KeyG", bubbles: true, cancelable: true })));
  await expect(page.locator(".zen-warn")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(700);

  // Ctrl+буква не уходит в браузер: ни строки поиска, ни окна загрузок
  const leaked = await page.evaluate(() => ["g", "j", "f", "l", "p"].filter((k) =>
    window.dispatchEvent(new KeyboardEvent("keydown", { key: k, code: `Key${k.toUpperCase()}`, ctrlKey: true, bubbles: true, cancelable: true }))));
  expect(leaked).toEqual([]);
  await expect(page.locator(".zen-root")).toBeVisible();

  await typeWords(page, 3);
  await expect(page.locator(".zen-counter")).toHaveText(/^3\/\d+/);

  // ник и своё число спрашивает сам портал; буквы идут в поле, а не в текст
  await page.keyboard.press("Escape");
  await page.locator("[data-zen-custom]").click();
  await page.locator(".zen-ask input").fill("5");
  await page.keyboard.press("Enter");
  await expect(page.locator(".zen-ask")).toHaveCount(0);
  await typeWords(page, 1);
  await expect(page.locator(".zen-counter")).toHaveText("1/5");
  await page.waitForTimeout(700); // два Esc подряд — это выход
  await page.keyboard.press("Escape");
  await page.locator("[data-zen-nick]").click();
  await page.keyboard.type("m");
  await expect(page.locator(".zen-ask input")).toHaveValue("m");
  await page.keyboard.press("Escape");
  await expect(page.locator(".zen-ask")).toHaveCount(0);
  await expect(page.locator(".zen-root")).toBeVisible();
  expect(await full()).toBe(true);

  // щелчок мышью не уводит курсор из поля: иначе расширения вроде Vimium забирают буквы себе
  await page.mouse.click(5, 300);
  await expect(page.getByLabel("portal input")).toBeFocused();
  await page.locator(".zen-restart button").click();
  await expect(page.getByLabel("portal input")).toBeFocused();

  await page.keyboard.press("Control+m");
  await expect(page.locator(".zen-root")).toHaveCount(0);
  await expect.poll(full).toBe(false);
  expect(await kbd()).toBe("unlock");
  expect(dialogs).toEqual([]);
});
