import { expect, test } from "@playwright/test";
import { skipCrewAsk } from "./helpers";

/** Окно «Ориона» однажды попало под общее правило .cockpit > * и сплющилось: текст и клавиши обрезались. */
test("Реплика «Ориона» видна целиком вместе с клавишами", async ({ page }) => {
  await skipCrewAsk(page);
  await page.goto("/");
  await page.locator('.nav-tab[data-zone="lounge"]').click();
  await page.evaluate(async () => {
    const path = "/src/guide/guideStore.ts";
    const { useGuide } = await import(/* @vite-ignore */ path);
    useGuide.setState({ popup: { trigger: "zone", idx: 0, lines: ["Комната отдыха: выбери карточку и нажми «Играть».", "Удачи!"] } });
  });
  const box = page.locator(".guide-dlg");
  await expect(box).toHaveCSS("position", "fixed");
  await expect(box.locator(".guide-line")).toBeInViewport({ ratio: 1 });
  await expect(box.locator(".guide-keys")).toBeInViewport({ ratio: 1 });
  const outer = (await box.boundingBox())!;
  const keys = (await box.locator(".guide-keys").boundingBox())!;
  expect(keys.y + keys.height).toBeLessThanOrEqual(outer.y + outer.height);
});
