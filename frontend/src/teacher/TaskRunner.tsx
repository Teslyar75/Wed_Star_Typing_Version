/** Выполнение задания: пункт за пунктом, письменный ответ проверяет сервер. */
import { useCallback, useEffect, useRef, useState } from "react";
import MicTransmit from "../english/MicTransmit";
import SpeakButton from "../english/SpeakButton";
import { P, SPEECH, api, why, type Attempt, type Exercise, type Item, type Task } from "./api";
import { tt } from "./texts";

/** Следующий незакрытый пункт после `at` по кругу: повторения одного слова не идут подряд. */
export function nextItem(items: Pick<Item, "done">[], at: number): number {
  for (let n = 1; n <= items.length; n++) {
    const i = (at + n) % items.length;
    if (!items[i]!.done) return i;
  }
  return -1;
}

function Answers({ ex, values, set, frozen, result }: {
  ex: Exercise; values: Record<string, string>; set: (id: string, v: string) => void; frozen: boolean; result: Attempt | null;
}) {
  const mark = (id: string) => {
    const p = result?.parts.find((x) => x.id === id);
    if (!p) return null;
    return (
      <span className={p.ok ? "acc-ok" : "acc-bad"} data-tch="verdict">
        {p.ok ? tt("right") : tt("wrong", p.answer)}
        {p.why && !p.ok ? <small className="muted"> {p.why}</small> : null}
      </span>
    );
  };
  const field = (id: string, label: string, auto = false) => (
    <label key={id} className="acc-inline">
      {label}
      <input name={id} lang={ex.lang} value={values[id] ?? ""} disabled={frozen} autoFocus={auto} autoComplete="off"
        autoCapitalize="off" spellCheck={false} onChange={(e) => set(id, e.target.value)} />
      {mark(id)}
    </label>
  );
  if (ex.kind === "lesson")
    return (
      <ol className="tch-drills">
        {ex.drills!.map((d) => (
          <li key={d.id}>
            {d.options.length ? (
              <fieldset disabled={frozen}>
                <legend lang={ex.lang}>{d.q}</legend>
                {d.options.map((o) => (
                  <label key={o} className="tch-option" lang={ex.lang}>
                    <input type="radio" name={d.id} checked={values[d.id] === o} onChange={() => set(d.id, o)} />
                    {o}
                  </label>
                ))}
                {mark(d.id)}
              </fieldset>
            ) : (
              field(d.id, d.q)
            )}
          </li>
        ))}
      </ol>
    );
  if (ex.kind === "verb") return <>{field("v2", tt("v2"), true)}{field("v3", tt("v3"))}</>;
  return field("text", tt("answer"), true);
}

export default function TaskRunner({ task, onExit }: { task: Task; onExit: () => void }) {
  const [items, setItems] = useState(task.items);
  const [at, setAt] = useState(() => nextItem(task.items, -1));
  const [ex, setEx] = useState<Exercise | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Attempt | null>(null);
  const [shown, setShown] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  const nextRef = useRef<HTMLButtonElement>(null);
  const item = items[at];
  const key = item?.key;

  const load = useCallback(async () => {
    if (!key) return;
    setEx(null);
    setValues({});
    setResult(null);
    setShown(false);
    setError("");
    try {
      setEx(await api<Exercise>(`${P}tasks/${task.id}/exercise?key=${encodeURIComponent(key)}`));
    } catch (e) {
      setError(why(e));
    }
  }, [key, task.id]);
  useEffect(() => void load(), [load, round]);
  useEffect(() => nextRef.current?.focus(), [result]);

  const send = async (body: { answers: Record<string, string> } | { score: number }) => {
    if (busy || !item) return;
    setBusy(true);
    setError("");
    try {
      const r = await api<Attempt>(`${P}tasks/${task.id}/attempt`, { item_key: item.key, ...body });
      setResult(r);
      setItems((list) => list.map((x) => (x.key === item.key ? { ...x, good: r.good, done: r.done, attempts: x.attempts + 1 } : x)));
    } catch (e) {
      setError(why(e));
    } finally {
      setBusy(false);
    }
  };
  const go = () => {
    setAt(nextItem(items, at));
    setRound((n) => n + 1);
  };

  const done = items.filter((x) => x.done).length;
  const need = ex ? ex.kind === "lesson" ? ex.drills!.map((d) => d.id) : ex.kind === "verb" ? ["v2", "v3"] : ["text"] : [];
  return (
    <section className="inst-panel ach-section tch-run" data-tch="runner">
      <header className="tch-head">
        <button type="button" className="hud-btn" onClick={onExit}>
          ← {tt("back")}
        </button>
        <h3>{task.title}</h3>
        <span className="muted">{tt("left", done, items.length)}</span>
      </header>
      <progress max={items.length} value={done} aria-label={tt("left", done, items.length)} />
      {error ? (
        <p role="alert" className="acc-bad">
          {error}{" "}
          {!ex && item ? (
            <button type="button" className="hud-btn" onClick={() => void load()}>
              {tt("retry")}
            </button>
          ) : null}
        </p>
      ) : null}
      {!item ? (
        <p className="acc-ok" role="status">
          {tt(task.role === "own" ? "all_done_own" : "all_done")}
        </p>
      ) : !ex ? (
        error ? null : <p className="muted">{tt("loading")}</p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (result) go();
            else if (need.every((id) => (values[id] ?? "").trim())) void send({ answers: values });
          }}
        >
          <p className="muted">{tt(ex.kind === "say" ? "say_only" : `write_${ex.kind}`)}</p>
          <p className="tch-prompt">{ex.kind === "word" || ex.kind === "sentence" ? ex.translation || ex.label : ex.label}</p>
          {ex.kind === "verb" || ex.kind === "say" ? <p className="muted">{ex.translation}</p> : null}
          {shown && !result ? (
            <div className="tch-answer" lang={ex.lang}>
              <strong>{ex.kind === "verb" ? `${ex.label} — ${ex.v2} — ${ex.v3}` : ex.label}</strong> {ex.ipa}
              {ex.sentences?.map((s) => (
                <p key={s.en}>
                  {s.en} <span className="muted">{s.ru}</span>
                </p>
              ))}
              <SpeakButton text={ex.label} label={tt("listen")} lang={SPEECH[ex.lang]} />
            </div>
          ) : null}
          {ex.kind === "say" ? null : (
            <Answers ex={ex} values={values} frozen={!!result || busy} result={ex.exam ? null : result}
              set={(id, v) => setValues((old) => ({ ...old, [id]: v }))} />
          )}
          {result ? (
            ex.exam ? <p role="status">{tt("answer_taken")}</p> :
            <p role="status" className={result.counted ? "acc-ok" : "acc-bad"}>
              {ex.kind === "lesson" && result.parts.length
                ? tt("score", result.parts.filter((p) => p.ok).length, result.parts.length)
                : result.parts.length ? null : `${result.score}%`}{" "}
              {tt("reps", Math.min(result.good, result.goal), result.goal)}
            </p>
          ) : null}
          <div className="acc-row">
            {result ? (
              <button ref={nextRef} type="submit" className="hud-btn amber">
                {tt("next")}
              </button>
            ) : ex.kind === "say" ? null : (
              <button type="submit" className="hud-btn amber" disabled={busy || !need.every((id) => (values[id] ?? "").trim())}>
                {tt("check")}
              </button>
            )}
            {!result && !ex.exam && ex.kind !== "lesson" && ex.kind !== "say" ? (
              <button type="button" className="hud-btn" aria-expanded={shown} onClick={() => setShown(!shown)}>
                {tt(shown ? "hide" : "hint")}
              </button>
            ) : null}
          </div>
          {!result && ex.kind !== "lesson" && (!ex.exam || ex.kind === "say") ? (
            <div className="tch-say">
              {ex.kind === "say" ? null : <strong>{tt("say")}</strong>}
              <MicTransmit key={`${ex.key}:${round}`} expected={ex.label} mode={ex.kind === "sentence" ? "sentence" : "word"}
                wordId={item.word_id ?? undefined} lang={SPEECH[ex.lang]}
                onResult={(score, heard) => {
                  if (heard) void send({ score: Math.round(score) });
                }} />
              <small className="muted">{tt("mic_note")}</small>
            </div>
          ) : null}
        </form>
      )}
    </section>
  );
}
