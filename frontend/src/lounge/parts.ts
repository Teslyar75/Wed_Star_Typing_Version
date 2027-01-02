/** Части «Отдыха» и порядок карточек — как LOUNGE_PARTS в stamina/nav.py (у сайта свои короткие id). */
export const COURSE_GROUPS = [
  { key: "group_langs", ids: ["python", "golang", "sql", "mongo"] },
  { key: "group_web", ids: ["html", "css", "javascript"] },
  { key: "group_data", ids: ["datascience", "ml", "neural", "pytorch"] },
  { key: "group_eng", ids: ["networks", "algorithms", "patterns", "architecture"] },
] as const;
export const PROJECT_IDS = ["player"] as const;

export const LOUNGE_PARTS = [
  { id: "games", ids: ["tetris", "snake", "breakout", "terraformer"] },
  { id: "trainers", ids: ["vim", "docker", "linux", "powershell"] },
  { id: "courses", ids: COURSE_GROUPS.flatMap((g) => [...g.ids]) },
  { id: "workshop", ids: [...PROJECT_IDS] },
  { id: "exams", ids: ["planet"] },          // позже — комиксы A2…C2
] as const;

/** Убраны на время (решение Сергея, 01.01.2027): код и рекорды целы, вернуть — убрать из списка. */
const HIDDEN: readonly string[] = ["terraformer"];
/** Игры одного скина: терраформирование — межпланетная история. Карточку видно везде, играть — только в своём скине. */
export const SKIN_ONLY: Record<string, string> = { planet: "spaceship" };
export const fitsSkin = (id: string, skin: string) => !HIDDEN.includes(id) && (SKIN_ONLY[id] ?? skin) === skin;
/** Полки «Отдыха», на которых есть хоть что-то. */
export const visibleParts = () =>
  LOUNGE_PARTS.map((p) => ({ id: p.id as PartId, ids: (p.ids as readonly string[]).filter((i) => !HIDDEN.includes(i)) })).filter((p) => p.ids.length > 0);
export type PartId = (typeof LOUNGE_PARTS)[number]["id"];
export const isPart = (id: string): id is PartId => LOUNGE_PARTS.some((p) => p.id === id);
export const partOf = (game: string): PartId =>
  LOUNGE_PARTS.find((p) => (p.ids as readonly string[]).includes(game))?.id ?? "games";
