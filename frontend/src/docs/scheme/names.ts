/** Подписи фигур, блоков и цветов — те же фразы-ключи, что на десктопе (stamina/scheme_templates.py). */
import { t } from "../../i18n";
import type { Block, BlockType, Color, Scheme, Shape } from "./types";

export const shapeNames = (): Record<Shape, string> => ({
  start: t("Начало или конец"), step: t("Действие"), if: t("Условие"), io: t("Ввод или вывод"), db: t("База данных"),
  service: t("Сервис"), user: t("Пользователь"), note: t("Заметка"), frame: t("Рамка"),
});
export const blockNames = (): Record<BlockType, string> => ({
  header: t("Шапка"), menu: t("Меню"), hero: t("Большой заголовок"), text: t("Текст"), image: t("Картинка"),
  cards: t("Карточки"), form: t("Форма"), buttons: t("Кнопки"), footer: t("Подвал"),
});
export const colorNames = (): Record<Color, string> => ({
  blue: t("Синий"), green: t("Зелёный"), amber: t("Жёлтый"), red: t("Красный"), violet: t("Фиолетовый"), gray: t("Серый"),
});

/** Надпись заготовки — фраза-ключ; «Товар 3» собрана из ключа «Товар {0}». */
export function tr(s: string): string {
  if (!s) return s;
  const m = /^(.*\s)(\d+)$/.exec(s);
  return m ? t(`${m[1]}{0}`).replace("{0}", m[2]) : t(s);
}

const trBlock = (b: Block): Block => ({
  ...b, title: tr(b.title), text: tr(b.text), items: b.items.map((i) => ({ ...i, text: tr(i.text), note: tr(i.note) })),
});

export function translated<T extends Scheme | Block>(data: T): T {
  if (!("kind" in data)) return trBlock(data as Block) as T;
  if (data.kind === "flow") {
    return { ...data, nodes: data.nodes.map((n) => ({ ...n, text: tr(n.text) })), edges: data.edges.map((e) => ({ ...e, text: tr(e.text) })) };
  }
  return { ...data, pages: data.pages.map((p) => ({ ...p, name: tr(p.name), blocks: p.blocks.map(trBlock) })) };
}

export const exampleSteps = (): string =>
  [t("Начало"), t("Ввести логин и пароль"), t("Пароль верный?"), `  ${t("да")}: ${t("Открыть кабинет")}`,
    `  ${t("нет")}: ${t("Показать ошибку")} -> ${t("Ввести логин и пароль")}`, t("Конец")].join("\n");
