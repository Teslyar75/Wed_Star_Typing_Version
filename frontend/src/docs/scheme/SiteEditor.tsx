/** Редактор макета сайта: страница из блоков, справа — поля выбранного блока. */
import { type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { t } from "../../i18n";
import { Dialog } from "./Dialog";
import type { EditorProps } from "./FlowEditor";
import { MenuButton, type MenuItem } from "./Menu";
import { SiteModel } from "./model";
import { blockNames, colorNames } from "./names";
import { Shapes } from "./SceneView";
import { ACCENTS, pageScene } from "./scene";
import { type Block, BLOCKS, type BlockType, COLORS, type Item, LIMITS, type Prim, type Site } from "./types";
import "./scheme.css";

const WITH_TITLE: BlockType[] = ["header", "hero", "text", "image", "cards", "form", "buttons", "footer"];
const WITH_TEXT: BlockType[] = ["hero", "text", "image", "cards", "form", "footer"];
const WITH_ITEMS: BlockType[] = ["header", "menu", "hero", "cards", "form", "buttons", "footer"];

export default function SiteEditor({ data, onChange, onClose, onExport, blocks }: EditorProps<Site> & { blocks: Record<string, Block> }) {
  const m = useRef<SiteModel>(null as unknown as SiteModel);
  if (!m.current) m.current = new SiteModel(data);
  const model = m.current;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [phone, setPhone] = useState(false);
  const [play, setPlay] = useState(false);
  const [width, setWidth] = useState(800);
  const [ask, setAsk] = useState<null | "new" | "copy" | "rename">(null);
  const [note, setNote] = useState("");
  const [drop, setDrop] = useState<{ from: number; to: number | null; y: number } | null>(null);
  const board = useRef<HTMLDivElement | null>(null);
  const side = useRef<HTMLDivElement | null>(null);
  const typing = useRef("");
  const names = blockNames();

  useLayoutEffect(() => {
    const el = board.current!;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth || 800);
    el.focus({ preventScroll: true });
    return () => ro.disconnect();
  }, []);

  const scene = pageScene(model.data, model.here, phone);
  const k = Math.min(1, (width - 24) / scene.w);
  const changed = () => {
    redraw();
    onChange(model.data);
  };
  /** Действие кнопкой: следующая буква в поле начнёт новый шаг отмены. */
  const act = (fn: () => unknown) => () => {
    typing.current = "";
    fn();
    changed();
  };
  const open = (id: string) => {
    typing.current = "";
    model.openPage(id);
    board.current!.scrollTop = 0;
    redraw();
  };
  const undo = (back: boolean) => {
    typing.current = "";
    if (model.undo(back)) changed();
  };
  const add = (type: BlockType) => {
    typing.current = "";
    if (blocks[type] && model.addBlock(blocks[type])) changed();
    else setNote(t("На странице слишком много блоков: предел — {0}").replace("{0}", String(LIMITS.blocks)));
  };
  useEffect(() => {
    board.current?.querySelector(`[data-block="${model.block}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [model.block]);

  const togglePlay = () => {
    setPlay(!play);
    setNote(play ? "" : t("Щёлкайте по кнопкам и ссылкам, как на настоящем сайте. Ещё раз «ПРОКЛИКАТЬ» — вернуться к правке."));
  };

  // -- мышь
  const blockAt = (e: PointerEvent) => {
    const r = board.current!.querySelector("svg")!.getBoundingClientRect();
    const y = (e.clientY - r.top) / k;
    return scene.blocks.findIndex((b) => b.y <= y && y < b.y + b.h);
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (play || e.button !== 0) return;
    const i = blockAt(e);
    model.block = scene.blocks[i]?.id ?? null;
    typing.current = "";
    if (i >= 0 && e.pointerType !== "touch") {
      setDrop({ from: i, to: null, y: e.clientY });
      (e.target as Element).setPointerCapture?.(e.pointerId);
    }
    redraw();
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!drop || (drop.to === null && Math.abs(e.clientY - drop.y) < 8)) return;
    const i = blockAt(e);
    if (i >= 0 && i !== drop.to) setDrop({ ...drop, to: i });
  };
  const up = () => {
    if (drop && drop.to !== null && drop.to !== drop.from) act(() => model.placeBlock(drop.to!))();
    setDrop(null);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== board.current) return;
    let used = true;
    const dir = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (e.ctrlKey || e.metaKey) {
      if (e.code === "KeyZ") undo(!e.shiftKey);
      else if (e.code === "KeyY") undo(false);
      else if (e.code === "KeyD") act(() => model.duplicate())();
      else used = false;
    } else if (dir && e.altKey) act(() => model.moveBlock(dir))();
    else if (dir) {
      model.cycle(dir);
      redraw();
    } else if (e.key === "Enter" || e.key === "F2") side.current?.querySelector<HTMLElement>("input,textarea")?.focus();
    else if ((e.key === "Delete" || e.key === "Backspace") && model.current) act(() => model.deleteBlock())();
    else if (e.key === "Escape") {
      if (play) togglePlay();
      else if (model.block) {
        model.block = null;
        redraw();
      } else if (onClose) onClose();
      else used = false;
    } else if (/^[1-9]$/.test(e.key)) add(BLOCKS[Number(e.key) - 1]);
    else used = false;
    if (used) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  // -- поля: набор в одном поле — один шаг отмены
  const field = (key: string, change: Partial<Pick<Block, "title" | "text" | "items">>) => {
    if (typing.current !== `${model.block}:${key}`) {
      typing.current = `${model.block}:${key}`;
      model.remember();
    }
    Object.assign(model.current!, change);
    changed();
  };
  const setItem = (i: number, change: Partial<Item>) =>
    field(`item${i}${Object.keys(change)}`, { items: model.current!.items.map((it, n) => (n === i ? { ...it, ...change } : it)) });

  const pageItems = (): MenuItem[] => [
    ...model.pages.map((p) => ({ label: p.name || t("Без названия"), on: p.id === model.page, run: () => open(p.id) })),
    { line: true, label: "" },
    { label: t("Новая страница…"), id: "sch-page-new", run: () => setAsk("new") },
    { label: t("Копия этой страницы…"), run: () => setAsk("copy") },
    { label: t("Переименовать…"), run: () => setAsk("rename") },
    { label: t("Удалить страницу"), off: model.pages.length < 2, run: act(() => model.deletePage()) },
  ];
  const named = (name: string) => {
    if (name.trim() && ask === "rename") act(() => model.renamePage(name))();
    else if (name.trim() && !model.addPage(name.trim(), ask === "copy")) setNote(t("Слишком много страниц: предел — {0}").replace("{0}", String(LIMITS.pages)));
    else if (name.trim()) changed();
    setAsk(null);
  };

  const b = model.current;
  const groups = new Map<string, Prim[]>();
  for (const it of scene.items) groups.set(it.ref ?? "", [...(groups.get(it.ref ?? "") ?? []), it]);
  const target = drop?.to !== null && drop ? scene.blocks[drop.to] : null;

  return (
    <div className="sch" data-testid="sch-site">
      <div className="docs-toolbar sch-bar">
        {onClose ? <button type="button" className="btn" data-testid="sch-back" onClick={onClose}>{t("◀ К ТЕКСТУ")}</button> : null}
        <MenuButton id="sch-page" className="btn" label={`${model.here.name || t("Без названия")} ▾`} items={pageItems} />
        <MenuButton id="sch-add" className="btn" label={t("+ БЛОК ▾")} items={() => BLOCKS.map((x, i) => ({ label: `${i + 1} · ${names[x]}`, id: `sch-add-${x}`, run: () => add(x) }))} />
        <button type="button" className="btn ghost" disabled={!b} onClick={act(() => model.moveBlock(-1))} title={t("Выше")} aria-label={t("Выше")}>▲</button>
        <button type="button" className="btn ghost" disabled={!b} onClick={act(() => model.moveBlock(1))} title={t("Ниже")} aria-label={t("Ниже")}>▼</button>
        <button type="button" className={"btn ghost" + (phone ? " docs-on" : "")} aria-pressed={phone} data-testid="sch-phone" onClick={() => setPhone(!phone)}>{t("ТЕЛЕФОН")}</button>
        <button type="button" className={"btn ghost" + (play ? " docs-on" : "")} aria-pressed={play} data-testid="sch-play" onClick={togglePlay}>{t("▶ ПРОКЛИКАТЬ")}</button>
        <MenuButton id="sch-color" label={t("ЦВЕТ ▾")}
          items={() => COLORS.map((c) => ({ label: <><i className="sch-dot" style={{ background: ACCENTS[c] }} />{colorNames()[c]}</>, on: model.data.accent === c, run: act(() => model.setAccent(c)) }))} />
        <button type="button" className="btn ghost" data-testid="sch-undo" onClick={() => undo(true)} title={t("Отменить")} aria-label={t("Отменить")}>↶</button>
        <button type="button" className="btn ghost" data-testid="sch-redo" onClick={() => undo(false)} title={t("Повторить")} aria-label={t("Повторить")}>↷</button>
        <button type="button" className="btn ghost" data-testid="sch-delete" disabled={!b} onClick={act(() => model.deleteBlock())}>{t("УДАЛИТЬ")}</button>
        <MenuButton id="sch-export" label={t("КАРТИНКОЙ ▾")} items={() => [{ label: "PNG", run: () => onExport("png") }, { label: "SVG", run: () => onExport("svg") },
          { label: t("Страницы HTML (.zip)"), id: "sch-export-zip", run: () => onExport("zip") }]} />
      </div>
      <div className="sch-site">
        <div ref={board} className="sch-page" tabIndex={0} role="application" aria-label={t("Макет сайта")} data-testid="sch-board"
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrop(null)} onKeyDown={onKey}
          onDoubleClick={() => side.current?.querySelector<HTMLElement>("input,textarea")?.focus()}>
          <svg width={scene.w * k} height={scene.h * k} viewBox={`0 0 ${scene.w} ${scene.h}`}>
            <Shapes items={groups.get("") ?? []} accent={model.data.accent} />
            {scene.blocks.map((x) => (
              <g key={x.id} data-block={x.id}>
                <Shapes items={groups.get(x.id) ?? []} accent={model.data.accent} />
                {x.id === model.block && !play ? <rect className="sch-sel block" x={2} y={x.y + 2} width={scene.w - 4} height={x.h - 4} /> : null}
              </g>
            ))}
            {!model.here.blocks.length ? (
              <foreignObject x={0} y={100} width={scene.w} height={200}>
                <div className="sch-empty-page">{t("Страница пуста. «+ БЛОК» — добавить шапку, текст, картинку…")}</div>
              </foreignObject>
            ) : null}
            {target ? <rect className="sch-drop" x={0} y={target.y + (drop!.to! > drop!.from ? target.h : 0) - 3} width={scene.w} height={6} /> : null}
            {play ? scene.hits.map((h, i) => (
              <rect key={i} className="sch-hit" x={h.x} y={h.y} width={h.w} height={h.h} tabIndex={0} role="link" data-testid="sch-hit"
                aria-label={model.pages.find((p) => p.id === h.to)?.name} onClick={() => open(h.to)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.stopPropagation();
                    open(h.to);
                  }
                }} />
            )) : null}
          </svg>
        </div>
        <div className="sch-side" ref={side} onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") board.current?.focus();
        }}>
          {b ? (
            <>
              <h4>{names[b.type]}</h4>
              {WITH_TITLE.includes(b.type) ? (
                <label>{t("Заголовок")}
                  <input value={b.title} maxLength={LIMITS.label} data-testid="sch-f-title" onChange={(e) => field("title", { title: e.target.value })} />
                </label>
              ) : null}
              {WITH_TEXT.includes(b.type) ? (
                <label>{b.type === "form" ? t("Надпись на кнопке") : t("Текст")}
                  <textarea rows={b.type === "form" ? 1 : 4} value={b.text} maxLength={LIMITS.text} data-testid="sch-f-text" onChange={(e) => field("text", { text: e.target.value })} />
                </label>
              ) : null}
              {WITH_ITEMS.includes(b.type) ? (
                <>
                  <span className="sch-cap">{b.type === "cards" ? t("Карточки") : b.type === "form" ? t("Поля") : b.type === "hero" || b.type === "buttons" ? t("Кнопки") : t("Ссылки")}</span>
                  {b.items.map((it, i) => (
                    <div className="sch-item" key={i}>
                      <div>
                        <input value={it.text} maxLength={LIMITS.label} aria-label={t("Надпись")} data-testid="sch-f-item" onChange={(e) => setItem(i, { text: e.target.value })} />
                        <button type="button" className="btn ghost" aria-label={t("Удалить")} title={t("Удалить")}
                          onClick={act(() => model.edit({ items: b.items.filter((_, n) => n !== i) }))}>✕</button>
                      </div>
                      {b.type === "cards" || b.type === "form" ? <input value={it.note} maxLength={LIMITS.text} aria-label={t("Пояснение")} placeholder={t("Пояснение")} onChange={(e) => setItem(i, { note: e.target.value })} /> : null}
                      {b.type !== "form" ? (
                        <select value={it.to} aria-label={t("Куда ведёт")} data-testid="sch-f-to" onChange={(e) => act(() => model.edit({ items: b.items.map((x, n) => (n === i ? { ...x, to: e.target.value } : x)) }))()}>
                          <option value="">{t("никуда не ведёт")}</option>
                          {model.pages.map((p) => <option key={p.id} value={p.id}>→ {p.name || t("Без названия")}</option>)}
                        </select>
                      ) : null}
                    </div>
                  ))}
                  <button type="button" className="btn ghost" data-testid="sch-f-add" disabled={b.items.length >= LIMITS.items}
                    onClick={act(() => model.edit({ items: [...b.items, { text: t("Пункт"), note: "", to: "" }] }))}>{t("+ СТРОКА")}</button>
                </>
              ) : null}
            </>
          ) : <p>{t("Выберите блок на странице — здесь появятся его надписи и ссылки.")}</p>}
        </div>
      </div>
      <div className="sch-hint" aria-live="polite">
        {note || t("Щелчок — выбрать блок, перетащить — переставить · ↑ ↓ — по блокам · Alt+↑ ↓ — переставить · Enter — к полям · Ctrl+D — копия · Delete — удалить")}
        <span className="sch-spoken">{b ? `${names[b.type]}: ${b.title}` : ""}</span>
      </div>
      {ask ? (
        <Dialog title={ask === "rename" ? t("Название страницы") : t("Новая страница")} onClose={() => setAsk(null)}>
          <form onSubmit={(e) => { e.preventDefault(); named(new FormData(e.currentTarget).get("name") as string); }}>
            <input name="name" data-first data-testid="sch-name" maxLength={LIMITS.label} defaultValue={ask === "rename" ? model.here.name : ""} />
            <div className="sch-row">
              <button type="submit" className="btn">{t("ГОТОВО")}</button>
              <button type="button" className="btn ghost" onClick={() => setAsk(null)}>{t("ОТМЕНА")}</button>
            </div>
          </form>
        </Dialog>
      ) : null}
    </div>
  );
}
