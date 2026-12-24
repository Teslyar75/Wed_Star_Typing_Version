/** Настройки → Слайды: свои фотографии и их список (как stamina/idle/mine_view.py). */
import { useCallback, useEffect, useRef, useState } from "react";
import { ti } from "./idleI18n";
import { deleteSlide, editSlide, listSlides, orderSlides, SlideError, slideUrl, uploadSlide, type Slide } from "./slidesApi";

const PAGE = 8;

export default function MySlides() {
  const [items, setItems] = useState<Slide[] | null>(null);
  const [login, setLogin] = useState(false);
  const [limit, setLimit] = useState(0);
  const [page, setPage] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const r = await listSlides();
      setItems(r.items);
      setLimit(r.limit);
      setLogin(false);
      return r.items;
    } catch (e) {
      if (e instanceof SlideError && e.status === 401) setLogin(true);
      else setNote(ti("mine_fail"));
      return null;
    }
  }, []);
  useEffect(() => void load(), [load]);

  /** Изменение на сервере; при сбое показываем настоящее состояние списка. */
  const act = async (fn: () => Promise<unknown>) => {
    setNote("");
    try {
      await fn();
    } catch {
      await load();
      setNote(ti("mine_fail"));
    }
  };

  const add = async (files: File[]) => {
    const n = { ok: 0, dup: 0, over: 0, net: 0, bad: [] as string[] };
    setNote("");
    for (const [i, f] of files.entries()) {
      setBusy(ti("mine_adding", i + 1, files.length));
      try {
        await uploadSlide(f); // по одному: ни память браузера, ни сервер не получают всё разом
        n.ok++;
      } catch (e) {
        const st = e instanceof SlideError ? e.status : 0;
        if (st === 409) n.dup++;
        else if (st === 422) n.over++;
        else if (st === 401) {
          setLogin(true);
          break;
        } else if (st || e instanceof TypeError) n.net++;
        else n.bad.push(f.name);
      }
    }
    setBusy("");
    const list = await load();
    if (n.ok && list) setPage(Math.floor((list.length - 1) / PAGE));
    setNote(
      [
        ti("mine_added", n.ok),
        n.dup && ti("mine_dup", n.dup),
        n.over && ti("mine_over", n.over, limit || 100),
        n.net && ti("mine_net", n.net),
        n.bad.length && ti("mine_bad", n.bad.slice(0, 3).join(", ") + (n.bad.length > 3 ? " …" : "")),
      ].filter(Boolean).join(" · "),
    );
  };

  if (login) return <p className="muted" data-testid="my-slides">{ti("mine_login")}</p>;
  const all = items || [];
  const last = Math.max(0, Math.ceil(all.length / PAGE) - 1);
  const cur = Math.min(page, last);
  const patch = (id: number, p: Partial<Slide>) => setItems((x) => (x || []).map((s) => (s.id === id ? { ...s, ...p } : s)));
  const move = (id: number, d: number) => {
    const next = [...all];
    const i = next.findIndex((s) => s.id === id);
    if (i < 0 || !next[i + d]) return;
    [next[i], next[i + d]] = [next[i + d]!, next[i]!];
    setItems(next);
    setPage(Math.floor((i + d) / PAGE));
    void act(() => orderSlides(next.map((s) => s.id)));
  };

  return (
    <section className="my-slides" data-testid="my-slides">
      <div className="settings-sys-title">{ti("mine_title")}</div>
      <p className="muted settings-sys-desc">{ti("mine_desc")}</p>
      <div className="my-slides-bar">
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = "";
            if (files.length) void add(files);
          }}
        />
        <button type="button" className="hud-btn amber" disabled={!!busy || !items} onClick={() => input.current?.click()}>
          ＋ {ti("mine_add")}
        </button>
        <span className="muted" role="status">
          {busy || (items && (all.length ? ti("mine_count", all.length, all.filter((s) => s.on).length) : ti("mine_empty")))}
        </span>
        {last > 0 && (
          <span className="my-slides-pages">
            <button type="button" className="hud-btn" aria-label="◀" disabled={!cur} onClick={() => setPage(cur - 1)}>◀</button>
            {cur + 1} / {last + 1}
            <button type="button" className="hud-btn" aria-label="▶" disabled={cur === last} onClick={() => setPage(cur + 1)}>▶</button>
          </span>
        )}
      </div>
      {note && <p className="my-slides-note" role="status">{note}</p>}
      <ul className="my-slides-grid">
        {all.slice(cur * PAGE, (cur + 1) * PAGE).map((s, k) => {
          const pos = cur * PAGE + k;
          return (
            <li key={s.id} className={s.on ? "" : "off"} data-slide={s.id}>
              <img src={slideUrl(s, "thumb")} alt={s.name} width={240} height={135} loading="lazy" />
              <input
                className="my-slides-name"
                aria-label={ti("mine_name")}
                defaultValue={s.name}
                key={s.name}
                maxLength={80}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                onBlur={(e) => {
                  const name = e.target.value.trim().replace(/\s+/g, " ");
                  if (name === s.name) return;
                  patch(s.id, { name });
                  void act(() => editSlide(s.id, { name }));
                }}
              />
              <div>
                <button type="button" className="hud-btn" title={ti("mine_left")} aria-label={ti("mine_left")} disabled={!pos} onClick={() => move(s.id, -1)}>◀</button>
                <button type="button" className="hud-btn" title={ti("mine_right")} aria-label={ti("mine_right")} disabled={pos === all.length - 1} onClick={() => move(s.id, 1)}>▶</button>
                <button
                  type="button"
                  className={`hud-btn ${s.on ? "amber" : ""}`}
                  aria-pressed={s.on}
                  onClick={() => {
                    patch(s.id, { on: !s.on });
                    void act(() => editSlide(s.id, { on: !s.on }));
                  }}
                >
                  {s.on ? `● ${ti("mine_on")}` : `○ ${ti("mine_off")}`}
                </button>
                <button
                  type="button"
                  className="hud-btn danger"
                  title={ti("mine_del")}
                  aria-label={ti("mine_del")}
                  onClick={() => {
                    if (!window.confirm(ti("mine_ask", s.name))) return;
                    setItems(all.filter((x) => x.id !== s.id));
                    void act(() => deleteSlide(s.id));
                  }}
                >
                  ✕
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
