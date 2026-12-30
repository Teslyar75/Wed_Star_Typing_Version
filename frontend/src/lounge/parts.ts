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
] as const;
export type PartId = (typeof LOUNGE_PARTS)[number]["id"];
export const isPart = (id: string): id is PartId => LOUNGE_PARTS.some((p) => p.id === id);
export const partOf = (game: string): PartId =>
  LOUNGE_PARTS.find((p) => (p.ids as readonly string[]).includes(game))?.id ?? "games";
