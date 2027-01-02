/**
 * Дерево «Опытного пилота»: раздел → пункты справа → вложенные списки (десктоп — stamina/nav.py, sub()).
 * Вкладки — те, что есть на сайте; уроки, миссии и тренажёры берутся у сервера при входе в список.
 */
import { getLang, t } from "../i18n";
import { ti } from "../idle/idleI18n";
import { ct } from "../lounge/courses/courseI18n";
import { partOf, visibleParts } from "../lounge/parts";
import type { TerminalKind } from "../lounge/terminalI18n";
import { tt } from "../lounge/terminalI18n";
import { PAGE_GROUPS } from "../languages/PageGroups";
import { ot } from "../orion/orionI18n";
import { CATALOG, say, st } from "../shop/catalog";
import { tt as taskText } from "../teacher/texts";
import { PLANET_TABS, pt } from "../planet/api";
import { missionTitle } from "../theme/voice";
import { screensForTab } from "./compartments";
import { EN_PAGES, LANGUAGES_PAGES } from "./routes";
import type { Tab } from "./tabs";
import type { ZoneId } from "./zones";
import { xt } from "./xpI18n";

export type NavNode = {
  id: string;
  label: string;
  /** Куда ведёт Enter: раздел и путь внутри него (см. place.ts). */
  tab?: Tab;
  path?: string[];
  /** Действие оболочки вместо раздела. */
  act?: "skin" | "shell";
  kids?: () => NavNode[] | Promise<NavNode[]>;
};

const CEFR = ["A1", "A2", "B1", "B2", "C1", "C2"];
const PAGE_LABEL: Record<string, string> = {
  overview: "en_overview", lessons: "en_lessons_tab", sets: "en_sets_hub", practice: "en_missions", reading: "en_reading",
  review: "en_systems_check", warehouse: "en_warehouse", book: "en_from_book_tab", lists: "en_lists", grammar: "lang_rules",
  "phrasal-verbs": "en_phrasal_tab", "word-formation": "en_word_formation",
};

async function get<T>(url: string): Promise<T> {
  const r = await fetch(url, { credentials: "include" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as T;
}

/** Уроки по модулям: подряд идущие с одним названием — один список. */
function modules(id: string, tab: Tab, path: string[], rows: { module: string; title: string }[]): NavNode[] {
  const out: { title: string; kids: NavNode[] }[] = [];
  rows.forEach((row, i) => {
    if (out[out.length - 1]?.title !== row.module) out.push({ title: row.module, kids: [] });
    out[out.length - 1]!.kids.push({ id: `${id}/${i}`, label: row.title, tab, path: [...path, String(i)] });
  });
  return out.map((m, i) => ({ id: `${id}/m${i}`, label: m.title, tab, path: m.kids[0]!.path, kids: () => m.kids }));
}

/* ── Иностранные языки ── */
const LANGS = ["en", "de", "es", "it", "fr"];

function languagePage(code: string, page: string, label: string): NavNode {
  const id = `languages:${code}/${page}`;
  const leaf = (arg: string, text: string): NavNode => ({ id: `${id}/${arg}`, label: text, tab: "languages", path: [code, page, arg] });
  const inside: Record<string, () => NavNode[]> = {
    path: () => CEFR.map((lv) => leaf(lv, lv)),
    grammar: () => (code === "en" ? CEFR.slice(0, 4) : CEFR).map((lv) => leaf(lv, lv)),
    sets: () => (code === "en"
      ? [leaf("std", t("en_sets_std")), leaf("cefr", "CEFR"), leaf("verbs", t("en_sets_verbs")), leaf("book", t("en_sets_book"))]
      : [leaf("freq", t("en_sets_std")), leaf("cefr", "CEFR")]),
    drills: () => ["dictation", "shadow", ...(code === "en" ? [] : ["gender"]), "sounds", "meaning"].map((d) => leaf(d, xt(d))),
  };
  return { id, label, tab: "languages", path: [code, page], kids: inside[page] };
}

function languageKids(code: string): NavNode[] {
  const have: readonly string[] = code === "en" ? EN_PAGES : LANGUAGES_PAGES;
  const groups = PAGE_GROUPS.map((g): NavNode => {
    const pages = g.pages.filter((p) => have.includes(p));
    if (pages.length === 1) return languagePage(code, pages[0]!, t(g.labelKey));
    return {
      id: `languages:${code}/g-${g.id}`, label: t(g.labelKey), tab: "languages", path: [code, pages[0]!],
      kids: () => pages.map((p) => languagePage(code, p, t(PAGE_LABEL[p]!))),
    };
  });
  return [...groups, languagePage(code, "settings", t("en_settings"))];
}

/* ── Отдых ── */
const TERMINALS: TerminalKind[] = ["docker", "linux", "powershell"];
const VIM_SIZES = [6, 6, 6, 6, 6, 8, 4, 5, 4, 4, 5];

async function vimKids(): Promise<NavNode[]> {
  const { lessons = [] } = await get<{ lessons?: { title: string }[] }>("/api/lounge/trainers/vim/lessons");
  const names = VIM_SIZES.flatMap((n, i) => Array<string>(n).fill(xt(`vim_${i}`)));
  return modules("lounge:vim", "lounge", ["vim"], lessons.map((l, i) => ({ module: names[i] ?? xt("exam"), title: l.title })));
}

async function courseKids(id: string): Promise<NavNode[]> {
  const { lessons } = await get<{ lessons: { title: string; module: string }[] }>(`/api/lounge/courses/${id}`);
  return modules(`lounge:${id}`, "lounge", [id], lessons.map((l, i) => ({ module: l.module, title: `${i + 1}. ${l.title}` })));
}

async function terminalKids(kind: string): Promise<NavNode[]> {
  const { missions } = await get<{ missions: { title: string }[] }>(`/api/lounge/terminal/${kind}/state`);
  return missions.map((m, i) => ({ id: `lounge:${kind}/${i}`, label: m.title, tab: "lounge", path: [kind, String(i)] }));
}

function loungeNode(id: string): NavNode {
  const node = (label: string, kids?: NavNode["kids"]): NavNode => ({ id: `lounge:${id}`, label, tab: "lounge", path: [id], kids });
  if (id === "vim") return node(t("lounge_vim_title"), vimKids);
  if ((TERMINALS as string[]).includes(id)) return node(tt(`${id}_title`), () => terminalKids(id));
  if (id === "planet") return node(pt("card_title"), () => PLANET_TABS.map((x) => ({ id: `lounge:planet/${x}`, label: pt(`tab_${x}`), tab: "lounge", path: ["planet", x] })));
  if (partOf(id) === "games") return node(t(id));
  return node(ct(`${id}_title`), () => courseKids(id));
}

/** Части «Отдыха»; внутри — игры, тренажёры, курсы и проекты со своими уроками. */
function lounge(): NavNode[] {
  return visibleParts().map((p) => ({
    id: `lounge:${p.id}`, label: p.id === "exams" ? pt("part_exams") : ct(`part_${p.id}`), tab: "lounge", path: [p.id], kids: () => p.ids.map(loungeNode),
  }));
}

/* ── Мостик ── */
async function missionKids(lang: string): Promise<NavNode[]> {
  const rows = await get<{ id: string; num: number; title: string }[]>(`/api/missions/drills?lang=${lang}`);
  return rows.map((m) => ({
    id: `missions/${m.id}`, label: `${m.num}. ${missionTitle(m.num, m.title, getLang())}`, tab: "missions", path: [lang, m.id],
  }));
}

function bridge(): NavNode[] {
  const inside: Partial<Record<Tab, () => NavNode[]>> = {
    missions: () => [["en", "ENGLISH QWERTY"], ["ru", xt("ru_keys")]].map(([lang, label]) => ({
      id: `missions/${lang}`, label: label!, tab: "missions", path: [lang!], kids: () => missionKids(lang!),
    })),
    log: () => [["stats", t("flog_tab_stats")], ["tasks", taskText("tasks")], ["ach", t("ach_title")], ["mt", t("flog_tab_mt")]]
      .map(([id, label]) => ({ id: `log/${id}`, label: label!, tab: "log", path: [id!] })),
  };
  return screensForTab("bridge").map((s) => ({ id: s.tab, label: t(s.labelKey), tab: s.tab, kids: inside[s.tab] }));
}

/* ── Скорочтение ── */
async function drillKids(): Promise<NavNode[]> {
  const { fetchCatalog } = await import("../speedread/drillApi");
  const { groups, drills } = await fetchCatalog();
  return groups.map((g) => ({
    id: `speedread:trainers/${g.id}`, label: g.title, tab: "speedread", path: ["trainers"],
    kids: () => drills.filter((d) => d.group === g.id)
      .map((d) => ({ id: `speedread:trainers/${d.code}`, label: d.title, tab: "speedread", path: ["trainers", d.code] })),
  }));
}

const tabs = (tab: Tab, rows: [string, string][], kids: Record<string, NavNode["kids"]> = {}): NavNode[] =>
  rows.map(([id, label]) => ({ id: `${tab}:${id}`, label, tab, path: [id], kids: kids[id] }));

/** Пункты раздела — чёрточки справа. */
export function leaves(zone: ZoneId): NavNode[] {
  switch (zone) {
    case "bridge":
      return bridge();
    case "languages":
      return LANGS.map((code) => ({ id: `languages:${code}`, label: xt(`lang_${code}`), tab: "languages", path: [code], kids: () => languageKids(code) }));
    case "speedread":
      return tabs("speedread", [["overview", t("sr_overview")], ["reader", t("hyperdrive")], ["book", t("sr_book")],
        ["trainers", t("sr_trainers_tab")], ["library", t("library")], ["journal", t("journal")], ["settings", t("settings")]],
      { trainers: drillKids });
    case "lounge":
      return lounge();
    case "radio":
      return tabs("radio", [["air", t("radio_air")], ["rx", t("radio_rx")]]);
    case "comm":
      return tabs("comm", [["general", t("Общий чат")], ["rooms", t("Комнаты")], ["dm", t("Личные")]]);
    case "orion":
      return tabs("orion", [["chat", ot("tab_chat")], ["agents", ot("tab_agents")], ["archive", ot("tab_archive")]]);
    case "terraformer":
      return [{ id: "terraformer", label: t("terraformer"), tab: "terraformer", kids: () => [
        { id: "terraformer/cefr", label: "CEFR", tab: "terraformer", path: ["cefr"] },
        { id: "terraformer/freq", label: xt("freq_course"), tab: "terraformer", path: ["freq"] },
      ] }];
    case "shop":
      return tabs("shop", [["all", st("showcase")], ...CATALOG.apps.map((a): [string, string] => [a.id, say(a.title)])]);
    case "settings":
      return tabs("settings", [["cabin", t("set_systems")], ["cabinMore", t("set_more")], ["guide", ti("guide")], ["skins", t("skins")],
        ["crew", t("crew")], ["slides", ti("tab")]]);
    default:
      return [{ id: zone, label: t(zone), tab: zone as Tab }];
  }
}

/** Пункты чёрточки «Домой»: действия самой оболочки. */
export function homeLeaves(): NavNode[] {
  return [{ id: "xp:skin", label: `◐ ${xt("skin_next")}`, act: "skin" }, { id: "xp:shell", label: `▣ ${xt("shell_off")}`, act: "shell" }];
}
