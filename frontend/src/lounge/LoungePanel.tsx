/** Комната отдыха — лобби как stamina/lounge/screen.LoungeScreen (игры + Vim + терминалы). */
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { openPlace, usePlace } from "../shell/place";
import { t } from "../i18n";
import { registerGoHandler, setDeepRoute } from "../shell/routeStore";
import SnakeGame from "./SnakeGame";
import TetrisGame from "./TetrisGame";
import BreakoutGame from "./BreakoutGame";
import VimGame from "./vim/VimGame";
import TerminalTrainer from "./TerminalTrainer";
import CoursePanel, { COURSE_IDS, type CourseId } from "./courses/CoursePanel";
import { ct } from "./courses/courseI18n";
import playerShot from "./courses/shots/player.webp";
import { COURSE_GROUPS, fitsSkin, isPart, partOf, SKIN_ONLY, visibleParts, type PartId } from "./parts";
import { chooseSkin, useSkin } from "../theme/skinStore";
import { pt } from "../planet/api";
import { COVER } from "../planet/art";
import { tt, type TerminalKind } from "./terminalI18n";
import { MODULES, usePhone } from "../mobileModule/mobileModuleStore";

// Тренажёр грузится отдельным файлом — только когда его открыли.
const TerraformerStrategy = lazy(() => import("../terraformer/TerraformerStrategy").then((m) => ({ default: m.TerraformerStrategy })));

const PlanetGame = lazy(() => import("../planet/PlanetGame"));

type GameId = "tetris" | "snake" | "breakout" | "terraformer" | "planet" | "vim" | TerminalKind | CourseId;

type GameMeta = {
  id: GameId;
  titleKey: string;
  subKey: string;
  blurbKey: string;
  tone: "cyan" | "ok" | "purple" | "amber";
  term?: boolean;
  course?: boolean;
};

const COURSE_TONES: Record<CourseId, GameMeta["tone"]> = {
  sql: "cyan", mongo: "ok", python: "amber", golang: "cyan", datascience: "ok", ml: "purple", neural: "purple", pytorch: "amber",
  networks: "ok", algorithms: "cyan", patterns: "purple", architecture: "ok", html: "amber", css: "cyan", javascript: "amber", player: "purple",
};

/** Что показать на превью: пара строк «живого» кода курса. */
const COURSE_PREVIEW: Record<CourseId, string[]> = {
  sql: ["SELECT s.name, COUNT(c.id)", "FROM ships s LEFT JOIN crew c", "GROUP BY s.id;", "Orion │ 4"],
  mongo: ["db.crew.aggregate([", "  { $match: { active: true } }", "])", "{ _id: \"Orion\", n: 3 }"],
  python: ["def fib():", "    while True:", "        yield a", "0 1 1 2 3 5 8"],
  golang: ["ch := make(chan int)", "go send(ch)", "fmt.Println(<-ch)", "42"],
  datascience: ["df.groupby(\"ship\")", "  .agg(n=(\"ms\", \"size\"))", "Orion   3", "Vega    2"],
  ml: ["err = X @ w + b - y", "w -= lr * X.T @ err / n", "loss 4.81", "loss 0.01"],
  neural: ["h = relu(X @ W1 + b1)", "p = softmax(h @ W2 + b2)", "dW2 = h.T @ dz2", "XOR: 0.01 0.99"],
  pytorch: ["opt.zero_grad()", "loss.backward()", "opt.step()", "acc 0.981"],
  networks: ["pc1$ ping 10.0.0.10", "64 bytes: ttl=63", "HTTP/1.1 200 OK", "pc1 ─ sw1 ─ r1 ─ srv"],
  algorithms: ["while lo < hi:", "    mid = (lo + hi) // 2", "    lo = mid + 1", "O(log n)"],
  patterns: ["class Logistics(ABC):", "    def create_transport(self): ...", "class SeaLogistics(Logistics):", "S · O · L · I · D"],
  architecture: ["HTTP → порт → ПРАВИЛА", "ПРАВИЛА → порт → база", "R + W > N", "SLO 99,9%"],
  html: ["<main>", "  <h1>Станция Орион</h1>", "  <button>Старт</button>", "</main>"],
  css: [".cards {", "  display: grid;", "  gap: 16px;", "▢ ▢ ▢"],
  javascript: ["const res = await fetch(url);", "list.addEventListener(", "  \"click\", toggle);", "Promise {}"],
  player: ["createAudioPlayer(", "  { uri: track.file_url });", "player.play();", "▶ 1:24 ━━━●── 3:51"],
};

const GAMES: GameMeta[] = [
  {
    id: "tetris",
    titleKey: "tetris",
    subKey: "lounge_tetris_sub",
    blurbKey: "lounge_tetris_blurb",
    tone: "cyan",
  },
  {
    id: "snake",
    titleKey: "snake",
    subKey: "lounge_snake_sub",
    blurbKey: "lounge_snake_blurb",
    tone: "ok",
  },
  {
    id: "breakout",
    titleKey: "breakout",
    subKey: "lounge_ark_sub",
    blurbKey: "lounge_ark_blurb",
    tone: "purple",
  },
  {
    id: "terraformer",
    titleKey: "terraformer",
    subKey: "terraformer_trainer_sub",
    blurbKey: "lounge_terraformer_blurb",
    tone: "amber",
  },
  { id: "planet", titleKey: "card_title", subKey: "card_sub", blurbKey: "card_blurb", tone: "ok" },
  {
    id: "vim",
    titleKey: "lounge_vim_title",
    subKey: "lounge_vim_sub",
    blurbKey: "lounge_vim_blurb",
    tone: "ok",
  },
  {
    id: "docker",
    titleKey: "docker_title",
    subKey: "docker_sub",
    blurbKey: "docker_blurb",
    tone: "cyan",
    term: true,
  },
  { id: "linux", titleKey: "linux_title", subKey: "linux_sub", blurbKey: "linux_blurb", tone: "ok", term: true },
  {
    id: "powershell",
    titleKey: "powershell_title",
    subKey: "powershell_sub",
    blurbKey: "powershell_blurb",
    tone: "amber",
    term: true,
  },
  ...COURSE_IDS.map((id): GameMeta => ({
    id, titleKey: `${id}_title`, subKey: `${id}_sub`, blurbKey: `${id}_blurb`, tone: COURSE_TONES[id], course: true,
  })),
];

export const ALL_IDS: GameId[] = GAMES.map((g) => g.id);
const NO_RECORDS = Object.fromEntries(ALL_IDS.map((id) => [id, 0])) as Record<GameId, number>;
const isCourse = (id: GameId): id is CourseId => (COURSE_IDS as readonly string[]).includes(id);
/** Под каким именем рекорд лежит на сервере: у курсов — как на десктопе. */
const scoreName = (id: GameId): string => (id === "player" ? "project_player" : isCourse(id) ? `course_${id}` : id);
const isTerminalKind = (id: GameId): id is TerminalKind =>
  id === "linux" || id === "docker" || id === "powershell";

function labelOf(g: GameMeta, field: "titleKey" | "subKey" | "blurbKey"): string {
  if (g.id === "planet") return pt(g[field] as "card_title");
  return g.course ? ct(g[field]) : g.term ? tt(g[field]) : t(g[field]);
}

/** Знаки технологий — те же файлы, что на десктопе (stamina/assets/lounge_emblems). У аркад своего знака нет. */
const EMBLEMS = Object.fromEntries(
  Object.entries(import.meta.glob<string>("./emblems/*.svg", { eager: true, query: "?url", import: "default" }))
    .map(([path, url]) => [path.slice(path.lastIndexOf("/") + 1, -4), url]),
);

/** Мини-превью как canvas на десктопе — без обводки, только тонированный фон. */
function Preview({ id, tone }: { id: GameId; tone: GameMeta["tone"] }) {
  if (id === "player") return <img className="lounge-shot" src={playerShot} alt={ct("player_title")} data-emblem={id} />;
  if (id === "planet") return <img className="lounge-shot" src={COVER} alt="" data-emblem={id} />;
  return (
    <div className={`lounge-prev tone-${tone}`} aria-hidden>
      <svg viewBox="0 0 200 90" preserveAspectRatio="xMidYMid meet">
        {isCourse(id) && COURSE_PREVIEW[id].map((line, n) => (
          <text key={line} x="64" y={24 + n * 15} className={n === 3 ? "head" : ""}>{line}</text>
        ))}
        {EMBLEMS[id] && <image href={EMBLEMS[id]} x="6" y="20" width="50" height="50" data-emblem={id} />}
        {id === "tetris" && (
          <>
            <rect x="78" y="10" width="18" height="18" />
            <rect x="78" y="28" width="18" height="18" />
            <rect x="78" y="46" width="18" height="18" />
            <rect x="96" y="46" width="18" height="18" />
            <rect x="60" y="64" width="18" height="18" />
            <rect x="78" y="64" width="18" height="18" />
            <rect x="96" y="64" width="18" height="18" />
          </>
        )}
        {id === "snake" && (
          <>
            <rect x="40" y="48" width="14" height="14" />
            <rect x="54" y="48" width="14" height="14" />
            <rect x="68" y="48" width="14" height="14" />
            <rect x="82" y="48" width="14" height="14" />
            <rect x="82" y="34" width="14" height="14" />
            <rect x="82" y="20" width="14" height="14" className="head" />
            <rect x="120" y="20" width="12" height="12" className="food" />
          </>
        )}
        {id === "terraformer" && (
          <>
            <polygon points="100,10 168,46 100,82 32,46" className="terraformer-ground" />
            <rect x="76" y="39" width="22" height="22" className="terraformer-building" />
            <rect x="104" y="48" width="18" height="18" className="terraformer-building" />
            <circle cx="64" cy="48" r="7" className="terraformer-robot" />
          </>
        )}
        {id === "vim" && (
          <g transform="translate(56 13.5) scale(0.7)">
            <rect x="20" y="18" width="160" height="54" rx="3" opacity="0.35" />
            {Array.from({ length: 4 }, (_, r) => (
              <rect key={r} x="28" y={26 + r * 11} width={120 - r * 18} height="6" opacity={0.75 - r * 0.12} />
            ))}
            <rect x="28" y="70" width="8" height="8" />
          </g>
        )}
        {id === "linux" && (
          <g transform="translate(56 13.5) scale(0.7)">
            <rect x="20" y="14" width="160" height="62" rx="4" opacity="0.28" />
            <rect x="30" y="24" width="14" height="8" />
            <rect x="50" y="24" width="82" height="8" opacity="0.7" />
            <rect x="30" y="38" width="110" height="6" opacity="0.45" />
            <rect x="30" y="50" width="90" height="6" opacity="0.45" />
            <rect x="30" y="62" width="10" height="8" className="head" />
          </g>
        )}
        {id === "docker" && (
          <g transform="translate(56 13.5) scale(0.7)">
            <rect x="34" y="44" width="132" height="22" rx="4" opacity="0.35" />
            <rect x="46" y="26" width="20" height="16" />
            <rect x="70" y="26" width="20" height="16" />
            <rect x="94" y="26" width="20" height="16" />
            <rect x="118" y="26" width="20" height="16" opacity="0.75" />
            <rect x="70" y="10" width="20" height="14" opacity="0.85" />
            <rect x="94" y="10" width="20" height="14" opacity="0.65" />
          </g>
        )}
        {id === "powershell" && (
          <g transform="translate(56 13.5) scale(0.7)">
            <rect x="20" y="14" width="160" height="62" rx="4" opacity="0.28" />
            <polygon points="32,26 48,36 32,46 32,40 40,36 32,32" />
            <rect x="56" y="32" width="76" height="8" opacity="0.8" />
            <rect x="32" y="54" width="118" height="6" opacity="0.45" />
            <rect x="56" y="64" width="24" height="6" className="head" />
          </g>
        )}
        {id === "breakout" && (
          <>
            {Array.from({ length: 3 }, (_, r) =>
              Array.from({ length: 8 }, (_, c) => (
                <rect
                  key={`${r}-${c}`}
                  x={12 + c * 22}
                  y={10 + r * 12}
                  width="20"
                  height="10"
                  opacity={1 - r * 0.2}
                />
              )),
            )}
            <rect x="78" y="72" width="44" height="8" className="paddle" />
            <circle cx="100" cy="58" r="5" className="ball" />
          </>
        )}
      </svg>
    </div>
  );
}

const PART_KEY = "st_lounge_part";

export default function LoungePanel() {
  const [active, setActive] = useState<GameId | null>(null);
  const [records, setRecords] = useState(NO_RECORDS);
  const [msg, setMsg] = useState("");
  const skin = useSkin((s) => s.skin.id);
  const parts = visibleParts();
  const [asked, setPart] = useState<PartId>(() => {
    const saved = localStorage.getItem(PART_KEY) ?? "";
    return isPart(saved) ? saved : "games";
  });
  const part = parts.some((p) => p.id === asked) ? asked : "games";
  const showPart = useCallback((id: PartId) => {
    localStorage.setItem(PART_KEY, id);
    setPart(id);
  }, []);
  const open = useCallback((id: GameId) => {
    showPart(partOf(id));                 // вернёмся из игры в ту же часть
    if (!fitsSkin(id, skin)) {            // в чужом скине — к карточке: она объяснит и включит свой
      setActive(null);
      return;
    }
    setActive(id);
  }, [showPart, skin]);

  useEffect(() => {
    if (active) {
      const g = GAMES.find((x) => x.id === active);
      setDeepRoute([
        { slug: "lobby", label: t("lounge_room") },
        { slug: active, label: g ? labelOf(g, "titleKey") : active },
      ]);
    } else {
      setDeepRoute([{ slug: "lobby", label: t("lounge_room") }]);
    }
  }, [active]);

  useEffect(() => {
    registerGoHandler((slugs) => {
      const leaf = slugs[slugs.length - 1];
      if (!leaf || leaf === "lobby") {
        setActive(null);
        return;
      }
      if ((ALL_IDS as string[]).includes(leaf)) open(leaf as GameId);
    });
    return () => registerGoHandler(null);
  }, [open]);

  usePlace("lounge", ([id, lesson]) => {
    if (isPart(id!)) {
      setActive(null);
      showPart(id);
      return;
    }
    open(id as GameId);
    if (lesson && fitsSkin(id!, skin)) openPlace(`lesson:${id}`, [lesson]);
  });

  const refreshRecords = useCallback(async () => {
    const next: Record<GameId, number> = { ...NO_RECORDS };
    await Promise.all(
      ALL_IDS.map(async (g) => {
        try {
          const rows = (await (await fetch(`/api/lounge/scores?game=${scoreName(g)}&limit=1`)).json()) as {
            score: number;
          }[];
          next[g] = rows[0]?.score ?? Number(localStorage.getItem(`st_${g}_best`) || "0");
        } catch {
          next[g] = Number(localStorage.getItem(`st_${g}_best`) || "0");
        }
      }),
    );
    setRecords(next);
  }, []);

  useEffect(() => {
    void refreshRecords();
  }, [refreshRecords, active]);

  const onScore = async (score: number) => {
    if (!active) return;
    const key = `st_${active}_best`;
    const prev = Number(localStorage.getItem(key) || "0");
    if (score > prev) localStorage.setItem(key, String(score));
    if (isTerminalKind(active) || isCourse(active)) {
      setMsg(`${t("lounge_xp")} · ${score}`);
      void refreshRecords();
      return;
    }
    try {
      await fetch("/api/lounge/scores", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ game: active, score }),
      });
      setMsg(`${t("lounge_xp")} · ${score}`);
      void refreshRecords();
    } catch {
      /* ignore */
    }
  };

  const backToLobby = () => {
    setActive(null);
    setMsg("");
  };

  if (active) {
    return (
      <section className="lounge lounge-play" data-nav-lock aria-label={msg || undefined}>
        {active === "snake" && (
          <SnakeGame record={records.snake} onLobby={backToLobby} onScore={onScore} />
        )}
        {active === "tetris" && (
          <TetrisGame record={records.tetris} onLobby={backToLobby} onScore={onScore} />
        )}
        {active === "breakout" && (
          <BreakoutGame record={records.breakout} onLobby={backToLobby} onScore={onScore} />
        )}
        {active === "terraformer" && (
          <Suspense fallback={<div className="muted">…</div>}>
            <TerraformerStrategy
              onBackToBay={backToLobby}
              backLabel={t("lounge_back_lobby")}
              embedded
            />
          </Suspense>
        )}
        {active === "planet" && <Suspense fallback={<div className="muted">…</div>}><PlanetGame onLobby={backToLobby} /></Suspense>}
        {active === "vim" && (
          <VimGame onLobby={backToLobby} onScore={onScore} />
        )}
        {isCourse(active) && <CoursePanel id={active} onLobby={backToLobby} onScore={onScore} />}
        {isTerminalKind(active) && (
          <TerminalTrainer kind={active} record={records[active]} onLobby={backToLobby} onScore={onScore} />
        )}
      </section>
    );
  }

  const groups: readonly { key: string; ids: readonly string[] }[] = part === "courses"
    ? COURSE_GROUPS : [{ key: "", ids: parts.find((p) => p.id === part)!.ids }];
  return (
    <section className="lounge lounge-lobby">
      <header className="lounge-head">
        <h2 className="route-title lounge-title">{t("lounge_room")}</h2>
        <p className="muted lounge-sub">{part === "exams" ? pt("about_exams") : ct(`about_${part}`)}</p>
      </header>

      <nav className="lounge-parts" aria-label={t("lounge_room")}>
        {parts.map((p) => (
          <button key={p.id} type="button" className={`hud-btn${p.id === part ? " amber" : ""}`} data-part={p.id}
            aria-pressed={p.id === part} onClick={() => showPart(p.id)}>{p.id === "exams" ? pt("part_exams") : ct(`part_${p.id}`)}</button>
        ))}
        {part === "courses" && (
          <span className="lounge-modules">
            <button type="button" className="hud-btn amber" data-lounge-module="courses" onClick={() => MODULES.courses.store.getState().openModule()}>
              {MODULES.courses.icon} {t("courses_mobile")}
            </button>
            <button type="button" className="hud-btn" data-lounge-module="phone" onClick={() => usePhone.getState().show("courses")}>
              📲 {t("phone_get")}
            </button>
          </span>
        )}
      </nav>

      <div className="lounge-grid-scroll">
        {groups.map((group) => (
        <div key={group.key}>
        {group.key && <h3 className="lounge-group">{ct(group.key)}</h3>}
        <div className="lounge-grid" data-nav-group="lounge-games">
          {group.ids.map((id) => GAMES.find((g) => g.id === id)!).map((g) => (
            <article key={g.id} className={`inst-panel lounge-card tone-${g.tone}${g.id === "planet" ? " lounge-wide" : ""}`} data-game-id={g.id}>
              <div className="lab">{labelOf(g, "subKey")}</div>
              <h3 className={`lounge-game-title tone-${g.tone}`}>{labelOf(g, "titleKey")}</h3>
              <p className="lounge-blurb">{labelOf(g, "blurbKey")}</p>
              {g.id !== "planet" && <div className="lounge-rec muted">
                {t("lounge_record")} {records[g.id]}
              </div>}
              <Preview id={g.id} tone={g.tone} />
              {!fitsSkin(g.id, skin) && <p className="lounge-blurb" data-skin-note>{pt("skin_note")}</p>}
              <button
                type="button"
                className={`hud-btn lounge-play-btn tone-${g.tone}`}
                onClick={() => (fitsSkin(g.id, skin) ? open(g.id) : chooseSkin(SKIN_ONLY[g.id]!))}
              >
                {!fitsSkin(g.id, skin) ? `◐ ${pt("skin_on")}` : part === "games" || part === "exams" ? `▶ ${t("lounge_play")}` : ct("open")}
              </button>
            </article>
          ))}
        </div>
        </div>
        ))}
      </div>

      <p className="muted lounge-foot">{t("lounge_controls")}</p>
    </section>
  );
}
