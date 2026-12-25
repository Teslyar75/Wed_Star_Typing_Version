import { expect, test, type Page } from "@playwright/test";
import { skipCrewAsk } from "./helpers";

test.describe.configure({ timeout: 90_000 });
const SLOW = { timeout: 30_000 };          // холодный dev-сервер собирает модули по первому запросу

/** Курсы и терминалы «Отдыха» в живом браузере: SQL и Go — сервер, Python — Pyodide на странице. */
async function openCourse(page: Page, id: string) {
  await skipCrewAsk(page);
  await page.goto("/");
  await page.locator('.nav-tab[data-zone="lounge"]').click();
  await page.locator(`[data-game-id="${id}"] .lounge-play-btn`).click();
}

async function solve(page: Page, step: string, code: string) {
  await page.locator(".course-steps button", { hasText: new RegExp(`^(✓ )?${step}$`) }).click();
  await page.locator("[data-testid=course-editor]").fill(code);
  await page.locator("[data-testid=course-check]").click();
  return page.locator("[data-testid=course-output]");
}

test("SQL: теория, вопрос и запрос с проверкой", async ({ page }) => {
  await openCourse(page, "sql");
  await expect(page.locator(".course-page h3")).toHaveText("Таблица, строка, SELECT", SLOW);
  await page.locator(".course-steps button", { hasText: /^1$/ }).click();
  await page.locator(".course-options button").nth(1).click();
  await expect(page.locator(".course-verdict.ok")).toBeVisible();
  const out = await solve(page, "2", "SELECT role, name FROM crew");
  await expect(out).toContainText("✗");
  await solve(page, "2", "SELECT name, role FROM crew");
  await expect(out).toContainText("Boris");
  await expect(out.locator(".ok")).toBeVisible();
  await page.screenshot({ path: "test-results/course-sql.png" });
});

test("Go: программа с горутинами выполняется на стенде", async ({ page }) => {
  await openCourse(page, "golang");
  const out = await solve(page, "2",
    'package main\nimport "fmt"\nfunc main() {\n\tch := make(chan int)\n\tgo func() { ch <- 80 }()\n\tfmt.Println("Hello, Orion!")\n\tfmt.Printf("fuel: %d%%\\n", <-ch)\n}');
  await expect(out.locator(".ok")).toBeVisible(SLOW);
});

test("Python: numpy и график matplotlib в браузере", async ({ page }) => {
  test.setTimeout(180_000);
  await openCourse(page, "datascience");
  await page.locator(".course-lesson", { hasText: "Matplotlib" }).click();
  const out = await solve(page, "2",
    'import matplotlib.pyplot as plt\nhour = [0, 1, 2, 3, 4, 5]\ntemp = [20, 24, 31, 45, 43, 38]\nfig, ax = plt.subplots()\nax.plot(hour, temp)\nax.set_title("Реактор")\nax.set_xlabel("час")\nax.set_ylabel("°C")');
  await expect(out.locator("img")).toBeVisible({ timeout: 150_000 });
  await expect(out.locator(".ok")).toBeVisible();
  await page.screenshot({ path: "test-results/course-plot.png" });
});

test("Linux: подсказка, частичный шаг и переход к следующей миссии", async ({ page }) => {
  await openCourse(page, "linux");
  const input = page.locator(".term-input");
  await expect(page.locator(".term-welcome-title").first()).toContainText("Миссия 1", SLOW);
  await page.locator("[data-testid=terminal-hint]").click();
  const out = page.locator("[data-testid=term-output]");
  await expect(out).toContainText("print working directory");
  for (const cmd of ["pwd", "whoami", "id"]) {
    await input.fill(cmd);
    await input.press("Enter");
    await expect(input).toBeEnabled();
  }
  await expect(out.locator(".term-entry-ok")).toBeVisible();
  await expect(page.locator(".term-page-title")).toContainText("Миссия 2");
  await expect(page.locator(".term-welcome-title").last()).toContainText("Миссия 2");      // задание — под разбором
  await page.screenshot({ path: "test-results/linux.png" });
});
