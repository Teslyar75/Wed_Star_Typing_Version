/** Загрузка и сохранение терраформера: один запрос на вход, запись — не чаще
 *  раза в минуту и при выходе. Без связи площадка хранится в браузере. */
import type { Pilot } from "./model";
import { TrainerModel } from "./model";

export type TerraState = {
  pilot: number | null; developer: boolean; unlock_pct: number; cefr: Record<string, number>; freq: Record<string, number>;
  rev: number; blueprint: unknown; choice: { cefr: string; freq: string };
};
const EMPTY: TerraState = { pilot: null, developer: false, unlock_pct: 80, cefr: {}, freq: {}, rev: 0, blueprint: null, choice: { cefr: "", freq: "" } };
const URL = "/api/terraformer";
let shared: Promise<TerraState> | null = null;

const put = (path: string, body: unknown, keepalive = false) =>
  fetch(URL + path, { method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive });

/** Отсек и тренажёр открываются подряд — второй раз сервер не спрашиваем. */
export function loadTerra(fresh = false): Promise<TerraState> {
  if (!shared || fresh) {
    shared = fetch(URL, { credentials: "include" })
      .then((r) => (r.ok ? (r.json() as Promise<TerraState>) : Promise.reject(new Error(String(r.status)))))
      .then((d) => ({ ...EMPTY, ...d }))
      .catch(() => { shared = null; return { ...EMPTY }; });
  }
  return shared;
}

const CHOICE = "st_terraformer_choice";
export function localChoice(): { cefr: string; freq: string } {
  try { return { cefr: "", freq: "", ...JSON.parse(localStorage.getItem(CHOICE) || "{}") }; } catch { return { cefr: "", freq: "" }; }
}
export async function chooseRobot(line: "cefr" | "freq", robot: string, st: TerraState) {
  st.choice = { ...st.choice, [line]: robot };
  if (st.pilot === null) { try { localStorage.setItem(CHOICE, JSON.stringify(st.choice)); } catch { /* приватный режим */ } }
  else await put("/choice", { robot }).catch(() => undefined);
}

type Local = { rev: number; dirty: boolean; blueprint: unknown };
export class SiteStore {
  private savedRev = -1;
  private sentRev = 0;
  private sentAt = Date.now();
  private busy = false;
  private archive = false;
  rev: number;
  constructor(public state: TerraState) { this.rev = state.rev; }
  private get slot() { return `st_terraformer_v7:${this.state.pilot ?? "guest"}`; }
  get pilot(): Pilot { return { cefr: this.state.cefr, developer: this.state.developer }; }

  open(): TrainerModel {
    let local: Local | null = null;
    try { local = JSON.parse(localStorage.getItem(this.slot) || "null") as Local | null; } catch { /* испорчено — берём с сервера */ }
    const mine = local && (this.state.pilot === null || !this.state.blueprint || (local.dirty && local.rev === this.rev));
    const model = (mine && TrainerModel.fromBlueprint(local!.blueprint, this.pilot))
      || TrainerModel.fromBlueprint(this.state.blueprint, this.pilot) || new TrainerModel(this.pilot);
    if (mine && this.state.pilot !== null) model.saveRev = 1;
    return model;
  }
  restart(): TrainerModel { this.archive = true; this.savedRev = -1; const m = new TrainerModel(this.pilot); m.saveRev = 1; this.sentRev = 0; return m; }

  /** Сохранить. now — при паузе и выходе; conflict — площадку изменили в другой вкладке. */
  async save(m: TrainerModel, now = false, leaving = false): Promise<"ok" | "conflict"> {
    if (this.busy && !leaving) return "ok";
    const at = m.saveRev;
    const guest = this.state.pilot === null;
    const send = !guest && at !== this.sentRev && (now || Date.now() - this.sentAt > 60_000);
    if (at === this.savedRev && !send) return "ok";
    const blueprint = m.toBlueprint();
    const keep = (dirty: boolean) => { try { localStorage.setItem(this.slot, JSON.stringify({ rev: this.rev, dirty, blueprint } satisfies Local)); } catch { /* нет места */ } };
    keep(at !== this.sentRev);
    this.savedRev = at;
    if (!send) return "ok";
    this.busy = true;
    this.sentAt = Date.now();
    try {
      // keepalive у браузера ограничен 64 КБ: большую площадку при закрытии держит браузер
      const r = await put("/blueprint", { blueprint, rev: this.rev, archive: this.archive }, leaving && JSON.stringify(blueprint).length < 60_000);
      if (r.status === 409) return "conflict";
      if (r.ok) {
        this.rev = ((await r.json()) as { rev: number }).rev;
        this.state.rev = this.rev;
        this.state.blueprint = blueprint;
        this.sentRev = at;
        this.archive = false;
        keep(m.saveRev !== at);
      }
    } catch { /* нет связи — площадка уже в браузере */ } finally { this.busy = false; }
    return "ok";
  }
}
