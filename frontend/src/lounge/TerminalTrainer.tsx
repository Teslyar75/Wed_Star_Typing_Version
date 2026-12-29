/** Интерактивный терминальный тренажёр (Linux, Docker, PowerShell) с миссиями, песочницей и учебником F2. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePlace } from "../shell/place";
import { t } from "../i18n";
import { ct } from "./courses/courseI18n";
import { tt, type TerminalKind } from "./terminalI18n";
import GameHelpOverlay from "./GameHelpOverlay";
import useFullscreenControl from "./useFullscreenControl";
import "./terminal.css";

type Mission = {
  id: string;
  title: string;
  subtitle: string;
  desc: string;
  hint: string;
  tips: number;
  xp: number;
  done: boolean;
};

type StatePayload = {
  kind: TerminalKind;
  title: string;
  cwd: string;
  prompt: string;
  missions: Mission[];
  completed_ids: string[];
  score: number;
  completions: string[];
  containers_count?: number;
  images_count?: number;
};

type RefCmd = {
  cmd: string;
  desc: string;
  example: string;
  sim: boolean;
};

type RefTopic = {
  id: string;
  title: string;
  blurb: string;
  theory: string[];
  commands: RefCmd[];
};

type RefPayload = {
  kind: TerminalKind;
  panel_title: string;
  sim_hint: string;
  real_hint: string;
  total: number;
  supported_count: number;
  topics: RefTopic[];
};

type LogEntry =
  | { kind: "cmd"; prompt: string; text: string }
  | { kind: "out"; text: string; err: boolean }
  | { kind: "ok"; text: string }
  | { kind: "info"; text: string }
  | { kind: "task"; mission: Mission };

type Props = {
  kind: TerminalKind;
  onLobby: () => void;
  onScore?: (score: number) => void;
  record?: number;
};

function MissionIntro({ mission }: { mission: Mission }) {
  return (
    <>
      <strong className="term-welcome-title">=== {mission.title} ===</strong>
      <p>{mission.desc}</p>
      <p className="term-welcome-task">&gt; {mission.hint}</p>
    </>
  );
}

export default function TerminalTrainer({ kind, onLobby, onScore, record = 0 }: Props) {
  const [state, setState] = useState<StatePayload | null>(null);
  const [refData, setRefData] = useState<RefPayload | null>(null);
  const [mode, setMode] = useState<"missions" | "sandbox">("missions");
  const [paused, setPaused] = useState(false);
  const [missionIdx, setMissionIdx] = useState(0);
  const [introIdx, setIntroIdx] = useState(0);     // задание, с которого начат этот экран
  const [refOpen, setRefOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [refTopicId, setRefTopicId] = useState<string>("");
  const [refQuery, setRefQuery] = useState("");
  const [cmd, setCmd] = useState("");
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState<number>(-1);
  const [backspaceErase, setBackspaceErase] = useState(true);

  const inputRef = useRef<HTMLInputElement>(null);
  const outRef = useRef<HTMLDivElement>(null);
  const fullscreen = useFullscreenControl();

  /** Стенд для миссии готовится до первой команды: её можно начать и с середины списка. */
  const prepareRef = useRef<(id?: string) => Promise<void>>(async () => undefined);
  prepareRef.current = async (id) => {
    if (!id || id === "sandbox") return;
    try {
      const res = await fetch(`/api/lounge/terminal/${kind}/mission`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mission_id: id }),
      });
      if (!res.ok) return;
      const j = (await res.json()) as { cwd: string; prompt: string };
      setState((prev) => (prev ? { ...prev, cwd: j.cwd, prompt: j.prompt } : prev));
    } catch {
      /* стенд подготовит и первая команда */
    }
  };

  const openMission = (idx: number) => {
    const mission = state?.missions[idx];
    if (!mission) return;
    setMode("missions");
    setMissionIdx(idx);
    setIntroIdx(idx);
    setLog([]);
    void prepareRef.current(mission.id);
    inputRef.current?.focus();
  };

  usePlace(`lesson:${kind}`, ([n]) => openMission(Number(n)), !!state);

  const loadState = useCallback(async () => {
    try {
      const res = await fetch(`/api/lounge/terminal/${kind}/state`, { credentials: "include" });
      if (!res.ok) return;
      const data = (await res.json()) as StatePayload;
      setState(data);
      const firstOpen = Math.max(0, data.missions.findIndex((m) => !m.done));
      setMissionIdx(firstOpen);
      setIntroIdx(firstOpen);
      void prepareRef.current(data.missions[firstOpen]?.id);
    } catch {
      /* ignore */
    }
  }, [kind]);

  const loadRef = useCallback(async () => {
    if (refData) return;
    try {
      const res = await fetch(`/api/lounge/terminal/${kind}/reference`, { credentials: "include" });
      if (!res.ok) return;
      const data = (await res.json()) as RefPayload;
      setRefData(data);
      if (data.topics[0]) setRefTopicId(data.topics[0].id);
    } catch {
      /* ignore */
    }
  }, [kind, refData]);

  useEffect(() => {
    setLog([]);
    setHistory([]);
    setHistIdx(-1);
    setCmd("");
    setRefData(null);
    setRefQuery("");
    void loadState();
  }, [loadState]);

  useEffect(() => {
    if (refOpen) void loadRef();
  }, [refOpen, loadRef]);

  useEffect(() => {
    const el = outRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [log]);

  const currentMission = state?.missions[missionIdx] ?? null;
  const introMission = state?.missions[introIdx] ?? null;
  const insertCommand = useCallback((text: string) => {
    setCmd(text);
    setTimeout(() => inputRef.current?.focus(), 0);
  }, []);

  const runCommand = useCallback(
    async (raw: string) => {
      const clean = raw.trim();
      if (!clean || busy || paused) return;
      if (clean === "clear" || clean === "cls") {
        setLog([{ kind: "info", text: tt("cleared") }]);
        setCmd("");
        return;
      }
      const prompt = state?.prompt ?? "$";
      setLog((prev) => [...prev, { kind: "cmd", prompt, text: clean }]);
      setHistory((prev) => (prev[prev.length - 1] === clean ? prev : [...prev.slice(-49), clean]));
      setHistIdx(-1);
      setCmd("");
      setBusy(true);
      try {
        const res = await fetch(`/api/lounge/terminal/${kind}/exec`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            cmd: clean,
            mission_id: mode === "missions" ? currentMission?.id ?? null : null,
          }),
        });
        if (!res.ok) return;
        const j = (await res.json()) as {
          output: string;
          exit_code: number;
          cwd: string;
          prompt: string;
          solved: boolean;
          solved_mission_id: string | null;
          xp_gained: number;
          completed_ids: string[];
          score: number;
          after: string;
          note: string;
          containers_count?: number;
        };
        const entries: LogEntry[] = [];
        if (j.output) entries.push({ kind: "out", text: j.output.replace(/\n$/, ""), err: j.exit_code !== 0 });
        if (j.solved) {
          const bonus = j.xp_gained > 0 ? ` ${tt("xp_plus", j.xp_gained)}` : "";
          entries.push({ kind: "ok", text: `${tt("solved_banner")}${bonus}` });
          if (j.after) entries.push({ kind: "info", text: ct("after", j.after) });
        } else if (j.note) {
          entries.push({ kind: "info", text: j.note });
        }
        if (entries.length) setLog((prev) => [...prev, ...entries]);

        setState((prev) => {
          if (!prev) return prev;
          const nextDone = new Set(j.completed_ids);
          return {
            ...prev,
            cwd: j.cwd,
            prompt: j.prompt,
            completed_ids: j.completed_ids,
            score: j.score,
            containers_count: j.containers_count ?? prev.containers_count,
            missions: prev.missions.map((m) => ({ ...m, done: nextDone.has(m.id) })),
          };
        });
        if (j.xp_gained > 0) onScore?.(j.score);
        if (j.solved && state && missionIdx + 1 < state.missions.length) {
          const following = state.missions[missionIdx + 1]!;
          setMissionIdx(missionIdx + 1);
          setLog((prev) => [...prev, { kind: "task", mission: following }]);
          void prepareRef.current(following.id);
        }
      } finally {
        setBusy(false);
        setTimeout(() => inputRef.current?.focus(), 0);
      }
    },
    [busy, currentMission?.id, kind, missionIdx, mode, onScore, paused, state],
  );

  /** F3: подсказки по одной, после последней — решение. Награда за миссию снижается. */
  const showTip = async () => {
    if (busy || mode !== "missions" || !currentMission?.tips) return;
    const res = await fetch(`/api/lounge/terminal/${kind}/hint`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mission_id: currentMission.id }),
    }).catch(() => null);
    if (!res?.ok) return;
    const j = (await res.json()) as { n: number; total: number; tip: string; solution: string[] };
    const text = j.solution.length ? `${ct("solution")}\n${j.solution.join("\n")}` : ct("tip_n", j.n, j.total, j.tip);
    setLog((prev) => [...prev, { kind: "info", text }]);
    inputRef.current?.focus();
  };
  const tipRef = useRef(showTip);
  tipRef.current = showTip;

  const handleReset = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/lounge/terminal/${kind}/reset`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clear_progress: false }),
      });
      if (res.ok) {
        const data = (await res.json()) as StatePayload;
        setState(data);
        setIntroIdx(missionIdx);
        void prepareRef.current(data.missions[missionIdx]?.id);
        setPaused(false);
        setCmd("");
        setHistory([]);
        setHistIdx(-1);
        setLog([{ kind: "info", text: tt("reset_done") }]);
      }
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  const handleAutocomplete = () => {
    const completions = state?.completions ?? [];
    const cur = cmd.trimStart();
    if (!cur || !completions.length) return;
    const low = cur.toLowerCase();
    const matches = completions.filter((c) => c.toLowerCase().startsWith(low));
    if (matches.length === 1) {
      setCmd(matches[0]!);
    } else if (matches.length > 1) {
      setLog((prev) => [
        ...prev,
        { kind: "info", text: `${tt("completions_hdr")} ${matches.slice(0, 8).join("  ·  ")}` },
      ]);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        e.stopPropagation();
        setRefOpen((v) => !v);
      } else if (e.key === "F1") {
        e.preventDefault();
        e.stopPropagation();
        setHelpOpen((v) => !v);
      } else if (e.key === "F3") {
        e.preventDefault();
        e.stopPropagation();
        void tipRef.current();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (helpOpen) setHelpOpen(false);
        else if (refOpen) setRefOpen(false);
        else onLobby();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [helpOpen, onLobby, refOpen]);

  const filteredRef = useMemo(() => {
    if (!refData) return [];
    const q = refQuery.trim().toLowerCase();
    if (q) {
      const list: RefCmd[] = [];
      for (const tp of refData.topics) {
        for (const c of tp.commands) {
          if (c.cmd.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q)) list.push(c);
        }
      }
      return list;
    }
    const tp = refData.topics.find((x) => x.id === refTopicId) ?? refData.topics[0];
    return tp?.commands ?? [];
  }, [refData, refQuery, refTopicId]);

  const activeTopic = useMemo(
    () => refData?.topics.find((x) => x.id === refTopicId) ?? refData?.topics[0] ?? null,
    [refData, refTopicId],
  );

  const missionTitle = mode === "missions" && currentMission
    ? currentMission.title
    : state?.title ?? tt(`${kind}_title`);
  const welcomeText = tt(`${kind}_welcome`);

  return (
    <div className="term-wrap" data-testid={`terminal-${kind}`} ref={fullscreen.ref}>
      <header className="term-page-head">
        <h2 className="term-page-title">{missionTitle}</h2>
        <div className="term-page-scores">
          <span>{tt("record_lbl")} {record}</span>
          <strong>{tt("score_lbl")} {state?.score ?? 0}</strong>
        </div>
      </header>

      <div className="term-control-row">
        <div className="term-head-actions">
          <button
            type="button"
            className="hud-btn"
            onClick={() => setPaused((value) => !value)}
            disabled={busy}
            aria-pressed={paused}
            data-testid="terminal-pause"
          >
            {paused ? t("lounge_continue") : t("lounge_pause")}
          </button>
          <button
            type="button"
            className="hud-btn amber"
            onClick={() => void handleReset()}
            disabled={busy}
            data-testid="terminal-restart"
          >
            {t("lounge_again")}
          </button>
          <button type="button" className="hud-btn" onClick={onLobby} data-testid="terminal-lobby">
            {t("lounge_back_lobby")}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => setHelpOpen((open) => !open)}
            aria-label={t("lounge_help_title")}
            aria-expanded={helpOpen}
            data-testid="terminal-help"
          >
            ?
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => void fullscreen.toggle()}
            aria-label={fullscreen.active ? t("lounge_exit_fullscreen") : t("lounge_fullscreen")}
            aria-pressed={fullscreen.active}
            data-testid="terminal-zen"
          >
            ⛶
          </button>
          <label className="term-checkbox">
            <input
              type="checkbox"
              checked={backspaceErase}
              onChange={(event) => setBackspaceErase(event.target.checked)}
            />
            ⌫ Backspace — стирать
          </label>
        </div>
      </div>

      <div className="term-tools-row">
        <button
          type="button"
          className={`hud-btn${refOpen ? " amber" : ""}`}
          onClick={() => setRefOpen((v) => !v)}
          data-testid="terminal-reference"
        >
          📖 {tt("ref_btn")} F2
        </button>
        <button
          type="button"
          className="hud-btn"
          onClick={() => void showTip()}
          disabled={busy || mode !== "missions" || !currentMission?.tips}
          data-testid="terminal-hint"
        >
          {ct("hint")}
        </button>
        <label className="term-checkbox">
          <input
            type="checkbox"
            checked={mode === "sandbox"}
            onChange={(event) => setMode(event.target.checked ? "sandbox" : "missions")}
            data-testid="terminal-sandbox"
          />
          {tt("sandbox_checkbox")}
        </label>
        <p className="muted term-key-help">{tt("terminal_key_help")}</p>
      </div>

      <div className={`term-main ${refOpen ? "with-ref" : ""}`}>
        <div className="term-left">
          <div className="term-console" onClick={() => inputRef.current?.focus()}>
            <div className="term-output" ref={outRef} data-testid="term-output">
              <div className="term-welcome">
                {mode === "missions" && introMission ? (
                  <MissionIntro mission={introMission} />
                ) : (
                  <p className="term-welcome-task">{tt("sandbox_banner")}</p>
                )}
                <p className="term-welcome-brand">{welcomeText}</p>
                <p className="term-entry-info">{tt(`${kind}_welcome_help`)}</p>
              </div>
              {log.map((entry, idx) => {
                if (entry.kind === "task") {
                  return <div key={idx} className="term-welcome"><MissionIntro mission={entry.mission} /></div>;
                }
                if (entry.kind === "cmd") {
                  return (
                    <div key={idx} className="term-entry-cmd">
                      <span className="term-entry-prompt">{entry.prompt}</span>
                      <span>{entry.text}</span>
                    </div>
                  );
                }
                if (entry.kind === "out") {
                  return (
                    <pre key={idx} className={`term-entry-out ${entry.err ? "err" : ""}`}>
                      {entry.text}
                    </pre>
                  );
                }
                if (entry.kind === "ok") {
                  return (
                    <div key={idx} className="term-entry-ok">
                      {entry.text}
                    </div>
                  );
                }
                return (
                  <div key={idx} className="term-entry-info">
                    {entry.text}
                  </div>
                );
              })}
            </div>
            <form
              className="term-input-row"
              onSubmit={(e) => {
                e.preventDefault();
                void runCommand(cmd);
              }}
            >
              <span className="term-prompt">{state?.prompt ?? "$"}</span>
              <input
                ref={inputRef}
                type="text"
                className="term-input"
                value={cmd}
                disabled={busy || paused}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                placeholder={tt("input_ph")}
                aria-label="terminal command"
                onChange={(e) => setCmd(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Backspace" && !backspaceErase) {
                    e.preventDefault();
                  } else if (e.key === "Tab") {
                    e.preventDefault();
                    handleAutocomplete();
                  } else if (e.key === "ArrowUp") {
                    if (!history.length) return;
                    e.preventDefault();
                    const next = histIdx < 0 ? history.length - 1 : Math.max(0, histIdx - 1);
                    setHistIdx(next);
                    setCmd(history[next] ?? "");
                  } else if (e.key === "ArrowDown") {
                    if (histIdx < 0) return;
                    e.preventDefault();
                    const next = histIdx + 1;
                    if (next >= history.length) {
                      setHistIdx(-1);
                      setCmd("");
                    } else {
                      setHistIdx(next);
                      setCmd(history[next] ?? "");
                    }
                  } else if (e.ctrlKey && e.key.toLowerCase() === "l") {
                    e.preventDefault();
                    setLog([{ kind: "info", text: tt("cleared") }]);
                  }
                }}
              />
            </form>
            <div className="term-status">
              <span>
                {mode === "sandbox"
                  ? tt("mode_sandbox")
                  : tt("mission_progress", missionIdx + 1, state?.missions.length ?? 0)}
              </span>
              <strong>{tt("xp_lbl", state?.score ?? 0)}</strong>
              <div className="term-progress" aria-label={tt("missions_done", state?.completed_ids.length ?? 0, state?.missions.length ?? 0)}>
                {state?.missions.map((mission, idx) => (
                  <button
                    key={mission.id}
                    type="button"
                    className={`term-progress-dot${mission.done ? " done" : ""}${idx === missionIdx ? " current" : ""}`}
                    onClick={() => openMission(idx)}
                    title={mission.title}
                    aria-label={`${mission.title}${mission.done ? " ✓" : ""}`}
                    aria-current={idx === missionIdx ? "step" : undefined}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>

        {refOpen ? (
          <aside className="inst-panel term-ref" data-testid="term-ref">
            <div className="term-ref-head">
              <h3>
                📖 {refData?.panel_title ?? tt("ref_btn")} ({refData?.total ?? 0})
              </h3>
              <button type="button" className="hud-btn" onClick={() => setRefOpen(false)}>
                ✕
              </button>
            </div>
            <input
              type="search"
              className="term-ref-search"
              value={refQuery}
              placeholder={tt("ref_search")}
              onChange={(e) => setRefQuery(e.target.value)}
            />
            {!refQuery.trim() && refData ? (
              <div className="term-ref-topics">
                {refData.topics.map((tp) => (
                  <button
                    key={tp.id}
                    type="button"
                    className={`hud-btn ${tp.id === activeTopic?.id ? "amber" : ""}`}
                    onClick={() => setRefTopicId(tp.id)}
                  >
                    {tp.title}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="term-ref-body">
              {!refQuery.trim() && activeTopic?.theory?.length ? (
                <div className="term-ref-theory">
                  <strong>{tt("ref_theory")}:</strong>
                  {activeTopic.theory.map((line, i) => (
                    <p key={i}>• {line}</p>
                  ))}
                </div>
              ) : null}
              {filteredRef.length === 0 ? (
                <p className="muted">{tt("ref_empty")}</p>
              ) : (
                filteredRef.map((c, idx) => (
                  <div key={`${c.cmd}-${idx}`} className="term-ref-cmd">
                    <div className="term-ref-cmd-top">
                      <code className="term-ref-code">{c.cmd}</code>
                      <div style={{ display: "flex", gap: "0.3rem", alignItems: "center" }}>
                        {c.sim ? <span className="term-ref-sim">{tt("ref_sim")}</span> : null}
                        <button
                          type="button"
                          className="hud-btn"
                          onClick={() => insertCommand(c.example || c.cmd)}
                        >
                          {tt("ref_use")}
                        </button>
                      </div>
                    </div>
                    <p className="term-ref-desc">{c.desc}</p>
                  </div>
                ))
              )}
            </div>
          </aside>
        ) : null}
      </div>

      <p className="muted term-foot">{tt("keys_foot")}</p>
      {fullscreen.failed && (
        <p className="game-shell-error" role="status">{t("lounge_fullscreen_failed")}</p>
      )}
      <GameHelpOverlay
        open={helpOpen}
        title={state?.title ?? tt(`${kind}_title`)}
        onClose={() => setHelpOpen(false)}
      >
        {currentMission ? (
          <>
            <p>{currentMission.desc}</p>
            <p>{currentMission.hint}</p>
          </>
        ) : (
          <p>{tt("sandbox_banner")}</p>
        )}
      </GameHelpOverlay>
    </div>
  );
}
