/** Каталог 12 терраформеров — как в stamina/terraformer_models.py и terraformer_bay.py. */
import { LEVELS } from "./strategy";
import { N_, tt } from "./terraI18n";
import type { TerraState } from "./store";

export type RobotLine = "cefr" | "freq";
export type RobotSpec = { id: string; line: RobotLine; name: string; caption: string };
const r = (id: string, line: RobotLine, name: string, caption: string): RobotSpec => ({ id, line, name, caption });

export const ROBOTS: RobotSpec[] = [
  r("a1", "cefr", "A1", N_("Колёсный разведчик · почвенный зонд и лопата")),
  r("a2", "cefr", "A2", N_("Гусеничный модуль · буровая рука")),
  r("b1_1", "cefr", "B1.1", N_("Шагоход · сканер почвы")),
  r("b1_2", "cefr", "B1.2", N_("Шагоход · водомёт и семенные капсулы")),
  r("b2_1", "cefr", "B2.1", N_("Четвероног · плуг и солнечные крылья")),
  r("b2_2", "cefr", "B2.2", N_("Четвероног · атмосферные вентили и рабочие руки")),
  r("c1", "cefr", "C1", N_("Тяжёлая платформа · мульти-манипулятор и дрон-отсек")),
  r("c2", "cefr", "C2", N_("Мега-терраформер · генератор атмосферы и рой дронов")),
  r("s1000", "freq", "S-1000", N_("ФУНДАМЕНТ · парящий дрон-сеятель")),
  r("s3000", "freq", "S-3000", N_("РАЗГОВОРНЫЙ · паук с поливочными шлангами")),
  r("s10k", "freq", "S-10K", N_("СВОБОДНЫЙ · кран, сборщик минералов, засев облаков")),
  r("s20k", "freq", "S-20K", N_("КАК НОСИТЕЛЬ · станция с лесом и метеобашнями")),
];
export const robotsOf = (line: RobotLine) => ROBOTS.filter((x) => x.line === line);

/** Дошёл ли пилот до робота: по словам уровня, а для A2 — ещё и по готовой платформе железа или кварца. */
export function robotLock(id: string, st: TerraState): { open: boolean; hint: string } {
  const robot = ROBOTS.find((x) => x.id === id)!;
  const chain = robotsOf(robot.line), i = chain.indexOf(robot);
  if (i <= 0 || st.developer) return { open: true, hint: "" };
  const pct = (k: number) => (robot.line === "cefr" ? st.cefr[LEVELS[k]!] : st.freq[chain[k]!.id]) ?? 0;
  const bp = st.blueprint as { platforms?: { complete: boolean; resource: string }[] } | null;
  if (id === "a2" && bp?.platforms?.some((p) => p.complete && (p.resource === "iron" || p.resource === "quartz"))) return { open: true, hint: "" };
  for (let k = 0; k < i; k++) {
    if (pct(k) < st.unlock_pct) return { open: false, hint: tt("🔒 Откроется после {0}: нужно {1}% (сейчас {2}%)", chain[k]!.name, st.unlock_pct, pct(k)) };
  }
  return { open: true, hint: "" };
}
