import { expect, test, type Page } from "@playwright/test";
import { partOf } from "../src/lounge/parts";
import { skipCrewAsk } from "./helpers";

test.describe.configure({ timeout: 90_000 });
const SLOW = { timeout: 30_000 };          // холодный dev-сервер собирает модули по первому запросу

/** Курсы и терминалы «Отдыха» в живом браузере: SQL и Go — сервер, Python — Pyodide на странице. */
async function openCourse(page: Page, id: string) {
  await skipCrewAsk(page);
  await page.goto("/");
  await page.locator('.nav-tab[data-zone="lounge"]').click();
  await page.locator(`[data-part="${partOf(id)}"]`).click();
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

test("JavaScript: страница живая, решение засчитано, вечный цикл остановлен", async ({ page }) => {
  await openCourse(page, "javascript");
  await page.locator(".course-lesson", { hasText: "Состояние и хранение" }).click();
  const code = `const value = document.querySelector("#value"), minus = document.querySelector("#minus");
let n = 0;
const draw = () => { value.textContent = n; minus.disabled = n === 0; };
const add = (d) => { n = Math.max(0, n + d); localStorage.setItem("count", n); draw(); };
function start() { n = Math.max(0, parseInt(localStorage.getItem("count"), 10) || 0); draw(); }
document.querySelector("#plus").addEventListener("click", () => add(1));
minus.addEventListener("click", () => add(-1));
start();`;
  const out = await solve(page, "2", code);
  await expect(out.locator(".ok")).toBeVisible(SLOW);
  const live = page.frameLocator("[data-testid=course-live]");
  await live.locator("#plus").click();
  await live.locator("#plus").click();
  await expect(live.locator("#value")).toHaveText("2");
  await page.screenshot({ path: "test-results/course-js.png" });
  await solve(page, "2", "while (true) {}");
  await page.waitForTimeout(1000);
  await expect(page.locator(".course-next")).toBeEnabled();      // страница курса не зависла
  await expect(out).toContainText("бесконечный цикл", SLOW);
});

test("CSS и HTML: проверка вида страницы, рамка не видит сайт", async ({ page }) => {
  await openCourse(page, "css");
  await page.locator(".course-lesson", { hasText: "Блочная модель" }).click();
  const out = await solve(page, "3", ".card { width: 300px; padding: 20px; border: 2px solid black; margin: 0 auto; } .card p { margin: 0; }");
  await expect(out).toContainText("box-sizing", SLOW);
  await solve(page, "3", ".card { box-sizing: border-box; width: 300px; padding: 20px; border: 2px solid black; margin: 0 auto; } .card p { margin: 0; }");
  await expect(out.locator(".ok")).toBeVisible(SLOW);
  await page.screenshot({ path: "test-results/course-css.png" });
  await openCourse(page, "javascript");
  await page.locator(".course-steps button", { hasText: /^3$/ }).click();
  await page.locator("[data-testid=course-editor]").fill("let r; try { r = parent.document.title } catch (e) { r = e.name } console.log(r)");
  await page.keyboard.press("F5");
  await expect(out).toContainText("SecurityError", SLOW);
});

test("Список уроков и урок прокручиваются колесом", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 600 });
  for (const id of ["player", "python"]) {
    await openCourse(page, id);
    for (const panel of [".course-menu", ".course-main"]) {
      const box = page.locator(panel);
      await expect.poll(() => box.evaluate((el) => el.scrollHeight - el.clientHeight), SLOW).toBeGreaterThan(20);
      await box.hover();
      await page.mouse.wheel(0, 5000);
      await expect.poll(() => box.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(2);
    }
  }
});

test("Сети: потерянный ответ виден на схеме, починка засчитывается", async ({ page }) => {
  await openCourse(page, "networks");
  await page.locator(".course-lesson", { hasText: "Маршруты и шлюз" }).click();
  const out = await solve(page, "3", "pc1$ ping 10.0.0.10");
  await expect(out).toContainText("100% packet loss", SLOW);
  await expect(out).toContainText("✗");
  const scheme = page.frameLocator("[data-testid=course-live]").locator("svg");
  await expect(scheme).toContainText("srv — ответ не вернулся: нет маршрута");
  await solve(page, "3", "srv$ ip route add default via 10.0.0.1\npc1$ ping 10.0.0.10");
  await expect(out.locator(".ok")).toBeVisible();
  await expect(scheme).toContainText("дошёл, ответ вернулся");
  await page.screenshot({ path: "test-results/course-networks.png" });
});

test("Справочник по курсам открывается окном из «Курсов»", async ({ page }) => {
  await skipCrewAsk(page);
  await page.goto("/");
  await page.locator('.nav-tab[data-zone="lounge"]').click();
  await page.locator('[data-part="courses"]').click();
  await page.locator('[data-lounge-module="courses"]').click();
  const book = page.frameLocator('iframe[src^="/courses-module/"]');
  await book.getByRole("button", { name: "СЕТИ" }).last().click(SLOW);
  await book.getByRole("button", { name: "Шпаргалка" }).click();
  await expect(book.getByText("Что показывает")).toBeVisible();
  await expect(book.getByRole("button", { name: /Все приложения/ })).toHaveCount(0);
  await page.screenshot({ path: "test-results/course-handbook.png" });
});
