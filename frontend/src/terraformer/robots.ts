/** Каталог 12 роботов-терраформеров двух линеек (1:1 с stamina/terraformer_models.py). */

export type RobotLine = "cefr" | "freq";

export type RobotChassis =
  | "rover"
  | "tracked"
  | "walker"
  | "quad"
  | "heavy"
  | "mega"
  | "drone"
  | "spider"
  | "crane"
  | "station";

export type RobotSpec = {
  id: string;
  line: RobotLine;
  level: number;
  name: string;
  caption: string;
  chassis: RobotChassis;
  cefrCode?: string;
  accent: string;
  body: string;
  core: string;
  sight: number;
  speed: number;
  work: number;
  holdCap: number;
};

export const ROBOTS: RobotSpec[] = [
  {
    id: "a1",
    line: "cefr",
    level: 1,
    name: "A1",
    cefrCode: "A1",
    caption: "Колёсный разведчик · почвенный зонд и лопата",
    chassis: "rover",
    accent: "#35bfe8",
    body: "#e3e7ec",
    core: "#5fe6ff",
    sight: 4,
    speed: 1.0,
    work: 1.0,
    holdCap: 5,
  },
  {
    id: "a2",
    line: "cefr",
    level: 2,
    name: "A2",
    cefrCode: "A2",
    caption: "Гусеничный модуль · буровая рука",
    chassis: "tracked",
    accent: "#35bfe8",
    body: "#dce3ec",
    core: "#5fe6ff",
    sight: 4,
    speed: 1.1,
    work: 1.25,
    holdCap: 7,
  },
  {
    id: "b1_1",
    line: "cefr",
    level: 3,
    name: "B1.1",
    cefrCode: "B1",
    caption: "Шагоход · сканер почвы",
    chassis: "walker",
    accent: "#38d9a9",
    body: "#dce7e8",
    core: "#63e6be",
    sight: 5,
    speed: 1.15,
    work: 1.4,
    holdCap: 8,
  },
  {
    id: "b1_2",
    line: "cefr",
    level: 4,
    name: "B1.2",
    cefrCode: "B1",
    caption: "Шагоход · водомёт и семенные капсулы",
    chassis: "walker",
    accent: "#38d9a9",
    body: "#d7e8e4",
    core: "#63e6be",
    sight: 5,
    speed: 1.2,
    work: 1.6,
    holdCap: 10,
  },
  {
    id: "b2_1",
    line: "cefr",
    level: 5,
    name: "B2.1",
    cefrCode: "B2",
    caption: "Четвероног · плуг и солнечные крылья",
    chassis: "quad",
    accent: "#74c0fc",
    body: "#dde5f0",
    core: "#74c0fc",
    sight: 6,
    speed: 1.3,
    work: 1.85,
    holdCap: 12,
  },
  {
    id: "b2_2",
    line: "cefr",
    level: 6,
    name: "B2.2",
    cefrCode: "B2",
    caption: "Четвероног · атмосферные вентили и рабочие руки",
    chassis: "quad",
    accent: "#74c0fc",
    body: "#d4e1f2",
    core: "#a5d8ff",
    sight: 6,
    speed: 1.35,
    work: 2.1,
    holdCap: 14,
  },
  {
    id: "c1",
    line: "cefr",
    level: 7,
    name: "C1",
    cefrCode: "C1",
    caption: "Тяжёлая платформа · мульти-манипулятор и дрон-отсек",
    chassis: "heavy",
    accent: "#b197fc",
    body: "#e2ddf2",
    core: "#d0bfff",
    sight: 7,
    speed: 1.45,
    work: 2.5,
    holdCap: 18,
  },
  {
    id: "c2",
    line: "cefr",
    level: 8,
    name: "C2",
    cefrCode: "C2",
    caption: "Мега-терраформер · генератор атмосферы и рой дронов",
    chassis: "mega",
    accent: "#ffd43b",
    body: "#f2ecd8",
    core: "#ffe066",
    sight: 8,
    speed: 1.6,
    work: 3.0,
    holdCap: 24,
  },
  {
    id: "s1000",
    line: "freq",
    level: 1,
    name: "S-1000",
    caption: "ФУНДАМЕНТ · парящий дрон-сеятель",
    chassis: "drone",
    accent: "#e7b437",
    body: "#ece5d3",
    core: "#5fe6ff",
    sight: 5,
    speed: 1.25,
    work: 1.15,
    holdCap: 6,
  },
  {
    id: "s3000",
    line: "freq",
    level: 2,
    name: "S-3000",
    caption: "РАЗГОВОРНЫЙ · паук с поливочными шлангами",
    chassis: "spider",
    accent: "#e7b437",
    body: "#e6dcc2",
    core: "#63e6be",
    sight: 6,
    speed: 1.35,
    work: 1.55,
    holdCap: 10,
  },
  {
    id: "s10k",
    line: "freq",
    level: 3,
    name: "S-10K",
    caption: "СВОБОДНЫЙ · кран, сборщик минералов, засев облаков",
    chassis: "crane",
    accent: "#f08c00",
    body: "#e8d6b0",
    core: "#ffd43b",
    sight: 7,
    speed: 1.45,
    work: 2.1,
    holdCap: 16,
  },
  {
    id: "s20k",
    line: "freq",
    level: 4,
    name: "S-20K",
    caption: "КАК НОСИТЕЛЬ · станция с лесом и метеобашнями",
    chassis: "station",
    accent: "#f59f00",
    body: "#f0e1be",
    core: "#69db7c",
    sight: 8,
    speed: 1.6,
    work: 2.8,
    holdCap: 22,
  },
];

export const DEEP_PLATFORM_KEY = "st_terraformer_deep_platform";
export const SELECTED_ROBOT_KEY = "st_terraformer_robot";

export function robotById(id: string): RobotSpec {
  return ROBOTS.find((r) => r.id === id) ?? ROBOTS[0]!;
}

export function loadSelectedRobotId(): string {
  try {
    return localStorage.getItem(SELECTED_ROBOT_KEY) || "a1";
  } catch {
    return "a1";
  }
}

export function saveSelectedRobotId(id: string): void {
  try {
    localStorage.setItem(SELECTED_ROBOT_KEY, id);
  } catch {
    /* ignore */
  }
}

export function hasDeepPlatformUnlocked(): boolean {
  try {
    return localStorage.getItem(DEEP_PLATFORM_KEY) === "1";
  } catch {
    return false;
  }
}

export function markDeepPlatformUnlocked(): void {
  try {
    localStorage.setItem(DEEP_PLATFORM_KEY, "1");
  } catch {
    /* ignore */
  }
}

export function isRobotUnlocked(
  r: RobotSpec,
  cefrPct: Record<string, number>,
  deepPlatform: boolean,
): boolean {
  if (r.id === "a1" || r.id === "s1000") return true;
  if (r.id === "a2" && deepPlatform) return true;
  if (r.line === "cefr") {
    const order = ["A1", "A2", "B1", "B2", "C1", "C2"];
    const idx = r.cefrCode ? order.indexOf(r.cefrCode) : 0;
    if (idx <= 0) return true;
    const prev = order[idx - 1]!;
    return (cefrPct[prev] ?? 0) >= 60;
  }
  const needByFreq: Record<string, number> = { s3000: 35, s10k: 65, s20k: 85 };
  const avg =
    Object.values(cefrPct).length > 0
      ? Object.values(cefrPct).reduce((a, b) => a + b, 0) / Object.values(cefrPct).length
      : 0;
  return avg >= (needByFreq[r.id] ?? 0);
}
