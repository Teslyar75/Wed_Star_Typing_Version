import { expect, test } from "@playwright/test";
import { skipCrewAsk } from "./helpers";

/** Десктоп → веб: та же книга C1/C2, те же правила проверки и навигация по уровню. */
test("advanced grammar: C1/C2 split, rules and exact choice check", async ({ page }) => {
  await skipCrewAsk(page);
  await page.goto("/");
  await page.locator('.nav-tab[data-zone="english"]').click();
  await expect(page.locator(".english")).toBeVisible();
  await page
    .locator(".en-nav")
    .getByRole("button", { name: /грамматика|grammar|граматика|grammatik/i })
    .click();
  await expect(page.locator(".en-grammar")).toBeVisible();

  await page.locator('[data-gram-source="advanced"]').click();
  await expect(page.locator('[data-gram-lesson="adv001"]')).toBeVisible();
  await expect(page.locator(".gram-exercise").first()).toBeVisible();
  // C1 has 50 lessons: adv001-adv010, adv021-adv050, adv091-adv100
  await expect(page.locator("[data-gram-lesson]")).toHaveCount(50);
  await expect(page.locator('[data-gram-lesson="adv011"]')).toHaveCount(0);

  await page.locator("[data-gram-rule]").click();
  await expect(page.locator(".gram-rules")).toBeVisible();

  const res = await page.request.get("/api/english/grammar/lessons/adv001?source=advanced");
  expect(res.ok()).toBeTruthy();
  const detail = await res.json();
  const exercises = detail.exercises as { type: string; a: number }[];
  const choiceIndex = exercises.findIndex((ex) => ex.type === "choice");
  expect(choiceIndex).toBeGreaterThanOrEqual(0);
  const answerIndex = exercises[choiceIndex].a;
  const drill = page.locator(".gram-exercise").nth(choiceIndex);
  await drill.locator(".gram-option").nth(answerIndex).click();
  await expect(drill.locator(".gram-verdict.ok")).toBeVisible();

  await page.locator('[data-gram-level="C2"]').click();
  await expect(page.locator('[data-gram-lesson="adv011"]')).toBeVisible();
  await expect(page.locator('[data-gram-lesson="adv001"]')).toHaveCount(0);
  // C2 has 50 lessons: adv011-adv020, adv051-adv090
  await expect(page.locator("[data-gram-lesson]")).toHaveCount(50);
});
