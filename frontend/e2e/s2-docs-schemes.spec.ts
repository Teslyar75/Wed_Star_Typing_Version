import { expect, test, type Page } from "@playwright/test";
import { enrollPilot } from "./helpers";

async function openDocs(page: Page, mark: string) {
  await enrollPilot(page, `${mark}${Date.now().toString(36).slice(-7)}`);
  await page.locator('.nav-tab[data-zone="docs"]').click();
  await expect(page.getByTestId("docs-panel")).toBeVisible();
}

test("блок-схема: заготовка, мышь, клавиши, сохранение", async ({ page }) => {
  await openDocs(page, "SF");
  await page.getByTestId("docs-new-scheme").click();
  await page.getByTestId("scheme-tpl-algorithm").click();
  const nodes = page.locator(".sch-node");
  await expect(nodes).toHaveCount(6);
  const n = page.locator('[data-ref="n2"]');
  const was = (await n.boundingBox())!;
  await page.mouse.move(was.x + 15, was.y + 10);
  await page.mouse.down();
  await page.mouse.move(was.x + 75, was.y + 12, { steps: 5 });
  await page.mouse.up();
  expect((await n.boundingBox())!.x).toBeGreaterThan(was.x + 40);
  await page.keyboard.press("n");
  await page.getByTestId("sch-input").fill("Новый шаг");
  await page.keyboard.press("Enter");
  await expect(nodes).toHaveCount(7);
  await expect(page.locator(".sch-edge")).toHaveCount(7);
  await expect(page.getByTestId("docs-status")).toHaveText(/Сохранено/i, { timeout: 8000 });
  await page.getByTestId("docs-back").click();
  await page.getByTestId("docs-row").first().click();
  await expect(page.getByText("Новый шаг").first()).toBeVisible();
});

test("макет: поля, прокликать, выгрузка страниц", async ({ page }) => {
  await openDocs(page, "SM");
  await page.getByTestId("docs-new-scheme").click();
  await page.getByTestId("scheme-tpl-shop").click();
  await page.locator('[data-block="b3"] text').first().click();
  await page.getByTestId("sch-f-title").fill("Наши товары");
  await expect(page.locator('[data-block="b3"]')).toContainText("Наши товары");
  await page.getByTestId("sch-play").click();
  await page.getByTestId("sch-hit").nth(1).click();
  await expect(page.getByTestId("sch-page")).toContainText("Корзина");
  await page.getByTestId("sch-export").click();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByTestId("sch-export-zip").click()]);
  expect(file.suggestedFilename()).toMatch(/\.zip$/);
});

test("картинка и схема в тексте; удаление насовсем спрашивает", async ({ page }) => {
  await openDocs(page, "ST");
  await page.getByTestId("docs-new").click();
  await page.getByTestId("docs-body").fill("текст\n");
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 200, height: 100 } });
  await page.getByTestId("docs-image-input").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: png });
  await expect(page.getByTestId("docs-body")).toHaveValue(/\]\(st:/);
  await page.getByTestId("docs-scheme").click();
  await page.getByTestId("scheme-steps").click();
  await page.getByTestId("steps-build").click();
  await expect(page.getByTestId("sch-board")).toBeVisible();
  await page.getByTestId("sch-back").click();
  await expect(page.getByTestId("docs-edit-scheme")).toHaveCount(1);
  await page.getByTestId("docs-visual").click();
  await expect.poll(() => page.locator("[data-testid=docs-preview] img").evaluateAll((xs) => xs.every((i) => (i as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await page.getByTestId("docs-back").click();
  await page.getByTestId("docs-trash-one").first().click();
  await page.getByTestId("docs-goto-trash").click();
  await page.getByTestId("docs-purge").first().click();
  await expect(page.getByTestId("docs-row")).toHaveCount(1);
  await page.getByTestId("docs-purge-yes").click();
  await expect(page.getByTestId("docs-row")).toHaveCount(0);
});
