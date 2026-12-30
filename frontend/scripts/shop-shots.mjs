/**
 * Снимки приложений для «Магазина»: телефонный экран 390×800, русский и английский.
 *   node scripts/shop-shots.mjs <папка PNG> [адрес MyLingoStar с пустой пробной базой]
 * Радио, проигрыватель, читалка и справочник снимаются с той же страницы, куда ведёт QR-код.
 * Другой адрес (сборка с этого компьютера) — SITE=http://127.0.0.1:8098/, часть приложений — ONLY=courses.
 * MyLingoStar нужен свой сервер: mylingo -listen 127.0.0.1:8097 -database <новый файл>.
 */
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";

const [out = "shop-shots", lingo] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const SITE = process.env.SITE ?? "https://teslyar75.github.io/My_Lab_Star_GO/";
const L = {
  ru: { skins: "Скины", search: "Поиск", view: "Вид страницы", sepia: "Сепия", close: "Закрыть", paste: "Вставить текст", title: "Название", text: "Текст", save: "Сохранить", sets: "Наборы", path: "Путь", today: "Сегодня", reg: "Зарегистрироваться", create: "Создать аккаунт",
    book: "Алиса в Стране чудес",
    page: "Алисе наскучило сидеть с сестрой без дела на берегу реки. Разок-другой она заглянула в книжку, которую читала сестра, но там не было ни картинок, ни разговоров.\n\n«Что толку в книжке, — подумала Алиса, — если в ней нет ни картинок, ни разговоров?»\n\nОна сидела и размышляла, не встать ли ей и не нарвать ли цветов для венка. Вдруг мимо пробежал белый кролик с красными глазами.\n\nКонечно, ничего удивительного в этом не было. Но когда кролик вынул из жилетного кармана часы, взглянул на них и помчался дальше, Алиса вскочила на ноги." },
  en: { skins: "Skins", search: "Search", view: "Page look", sepia: "Sepia", close: "Close", paste: "Paste text", title: "Title", text: "Text", save: "Save", sets: "Sets", path: "Path", today: "Today", reg: "Register", create: "Create an account",
    book: "Alice's Adventures in Wonderland",
    page: "Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it.\n\n“And what is the use of a book,” thought Alice, “without pictures or conversations?”\n\nSo she was considering in her own mind whether the pleasure of making a daisy-chain would be worth the trouble of getting up and picking the daisies, when suddenly a White Rabbit with pink eyes ran close by her." },
};
/** Вкладка внизу экрана. */
const tab = (p, name) => p.getByText(name, { exact: true }).last().click();

const steps = {
  async radio(p, t, shot) {
    await p.waitForTimeout(5000);
    await shot(1);
    await tab(p, t.search);
    await p.locator("input").first().fill("jazz");
    await p.keyboard.press("Enter");
    await p.waitForTimeout(6000);
    await shot(2);
    await tab(p, t.skins);
    await p.waitForTimeout(2500);
    await shot(3);
  },
  async player(p, _t, shot) {
    await p.waitForTimeout(6000);
    await shot(1);
    await tab(p, L.ru.search);
    await p.locator("input").first().fill("jazz");
    await p.waitForTimeout(6000);
    await shot(2);
    await tab(p, L.ru.skins);
    await p.waitForTimeout(2000);
    await p.getByText("Неоновая Ночь").first().evaluate((el) => el.scrollIntoView({ block: "start" }));
    await p.waitForTimeout(1500);
    await shot(3);
  },
  async reader(p, t, shot) {
    await tab(p, t.paste);
    await p.getByLabel(t.title, { exact: true }).fill(t.book);
    await p.getByLabel(t.text, { exact: true }).fill(t.page);
    await tab(p, t.save);
    await p.waitForTimeout(2500);
    await shot(1);
    await p.getByLabel(t.view).click();
    await p.getByRole("button", { name: t.sepia }).click();
    await p.waitForTimeout(700);
    await shot(2);
    await p.getByLabel(t.close, { exact: true }).last().click();
    await p.getByLabel(t.close, { exact: true }).first().click();
    await p.waitForTimeout(700);
    await tab(p, t.skins);
    await p.waitForTimeout(2000);
    await shot(3);
  },
  async courses(p, _t, shot) {
    await shot(1);
    await p.getByRole("button", { name: /^(СЕТИ|NETWORKS)$/ }).click();
    await p.waitForTimeout(700);
    await p.getByRole("button", { name: "Маршруты и шлюз" }).click();
    await p.waitForTimeout(1200);
    await shot(2);
    for (let n = 0; n < 2; n += 1) await p.locator('[aria-label="Закрыть"]:visible, [aria-label="Close"]:visible').first().click();
    await p.getByRole("tab").nth(1).click();
    await p.locator("input:visible").fill("индекс");
    await p.waitForTimeout(1200);
    await shot(3);
  },
  async languages(p, t, shot) {
    await p.getByText(t.reg).last().click();
    await p.locator("input").nth(0).fill(`Shop${randomBytes(2).toString("hex")}`);
    await p.locator("input").nth(1).fill(String(100000 + randomBytes(2).readUInt16BE()));
    await tab(p, t.create);
    await p.waitForTimeout(5000);
    for (const [n, name] of [[1, t.path], [2, t.sets], [3, t.today]]) {
      await tab(p, name);
      await p.waitForTimeout(4000);
      await shot(n);
    }
  },
};

const browser = await chromium.launch();
const jobs = (process.env.ONLY?.split(",") ?? ["radio", "player", "reader", "courses", ...(lingo ? ["languages"] : [])])
  .flatMap((id) => ["ru", "en"].filter((lang) => id !== "player" || lang === "ru").map((lang) => [id, lang]));
await Promise.all(jobs.map(async ([id, lang]) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, locale: lang === "ru" ? "ru-RU" : "en-US", isMobile: true, hasTouch: true });
  await ctx.addInitScript((l) => localStorage.setItem("st_lang", l), lang);
  const p = await ctx.newPage();
  p.setDefaultTimeout(9000);
  const shot = (n) => p.screenshot({ path: `${out}/${id}-${lang}-${n}.png` });
  try {
    await p.goto(id === "languages" ? `${lingo}/mobile-module/` : `${SITE}${id}-module/`, { timeout: 30_000 });
    await p.waitForTimeout(3500);
    await steps[id](p, L[lang], shot);
  } catch (e) {
    console.log(id, lang, String(e.message).split("\n")[0]);
    await shot("error");
    if (process.env.DEBUG) console.log((await p.locator("body").innerText()).replace(/\n+/g, " | ").slice(0, 700));
  }
  await ctx.close();
}));
await browser.close();
