/** Гид G3: события — новое звание, личный рекорд, серия ошибок. Окна ждут паузы в наборе (очередь стора). */
import { useEffect } from "react";
import { t } from "../i18n";
import { useSkin } from "../theme/skinStore";
import { skinRank } from "../theme/voice";
import { checkRecord, ERROR_STREAK, isRankUp } from "./guideLogic";
import { useGuide } from "./guideStore";
import { orionApi } from "../orion/orionApi";
import { useAgentWizard } from "../orion/agentWizardStore";
import { aw } from "../orion/agentWizardI18n";

export type SessionDetail = { cpm: number; acc: number; chars: number };
export const SESSION_EVENT = "st-session";

const skin = () => useSkin.getState().skin.id;

export async function onSession(seg: SessionDetail, fetchMe: () => Promise<{ rank?: string } | null>) {
  const g = useGuide.getState();
  if (!g.pilot || g.st.id === "none") return;
  const rec = checkRecord(g.st.bests, seg);
  g.patch({ bests: rec.bests });
  if (rec.kind) {
    g.fire("record", {
      linesKey: `record:${rec.kind}`,
      skin: skin(),
      vars: { cpm: Math.round(seg.cpm), acc: seg.acc, prev: Math.round(rec.prev) },
    });
  }
  const me = await fetchMe().catch(() => null);
  const rank = me?.rank;
  const st = useGuide.getState().st;
  if (rank && isRankUp(st.last_rank, rank)) {
    useGuide.getState().fire("rank_up", { skin: skin(), vars: { rank: skinRank(rank, "ru") } });
  }
  if (rank) useGuide.getState().patch({ last_rank: rank });
}

/** Один раз за всё время: гид рассказывает, что его можно заменить ИИ-агентом. */
export const INVITE = "agent_invite";
export const INVITE_AFTER_MS = 4 * 60_000;

export async function inviteAgent(agents: () => Promise<{ kind: string }[]>) {
  const g = useGuide.getState();
  if (!g.pilot || g.st.id === "none" || g.st.seen.includes(INVITE)) return;
  const pilot = g.pilot;
  const list = await agents().catch(() => null);
  if (!list || list.some((a) => a.kind !== "opencode") || useGuide.getState().pilot !== pilot) return;
  useGuide.getState().fire(INVITE, {
    skin: skin(),
    lines: [aw("invite_1"), aw("invite_2")],
    onYes: () => useAgentWizard.getState().show(),
  });
}

export default function GuideEvents() {
  useEffect(() => {
    let errs = 0;
    const onType = (e: Event) => {
      const d = (e as CustomEvent<{ ok: boolean; want?: string | null }>).detail;
      if (!d) return;
      if (d.ok) {
        errs = 0;
        return;
      }
      errs += 1;
      if (errs === ERROR_STREAK) {
        const key = d.want === " " ? "пробел" : (d.want || "?").toUpperCase();
        useGuide.getState().fire("error_streak", { skin: skin(), vars: { key } });
      }
    };
    const onSess = (e: Event) => {
      const d = (e as CustomEvent<SessionDetail>).detail;
      if (d)
        void onSession(d, async () => {
          // звание текущего пилота (в /me его нет, roster ограничен 40 карточками)
          const r = await fetch("/api/sessions/summary", { credentials: "include" });
          return r.ok ? ((await r.json()) as { rank?: string }) : null;
        });
    };
    window.addEventListener("st-type", onType);
    window.addEventListener(SESSION_EVENT, onSess);
    /* шутки/факты: опрос раз в минуту; интервал 5–40 мин как desktop guide_idle */
    const jokeIv = window.setInterval(() => useGuide.getState().maybeOfferJoke(), 60_000);
    /* первый шанс не сразу после знакомства */
    const jokeSoon = window.setTimeout(() => useGuide.getState().maybeOfferJoke(), 180_000);
    const invite = window.setInterval(() => void inviteAgent(async () => (await orionApi.agents()).items), INVITE_AFTER_MS);
    return () => {
      window.clearInterval(invite);
      window.removeEventListener("st-type", onType);
      window.removeEventListener(SESSION_EVENT, onSess);
      window.clearInterval(jokeIv);
      window.clearTimeout(jokeSoon);
    };
  }, []);
  return null;
}

/** Имя зоны «Мостик» в словаре скина (для реплик). */
export function bridgeName(): string {
  return t("bridge");
}
