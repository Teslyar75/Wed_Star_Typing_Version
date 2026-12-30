/** Раздел «Цвета» в настройках портала: темы одним щелчком, под ними подстройка каждого цвета. */
import { SERIKA, normalizeColors, skinPalette, themeOf, weak, type ColorBook, type Own, type Palette } from "./zenColors";

export type Look = { palette: "serika" | "skin"; colors: Own };
type Props = { book: ColorBook; T: (s: string) => string; look: Look; now: Palette; onLook: (l: Look) => void };

export default function ZenThemes({ book, T, look, now, onLook }: Props) {
  const own = normalizeColors(look.colors);
  const plain = !Object.keys(own).length;
  const theme = themeOf(book, own);
  const tiles: { key: string; name: string; c: Own; on: boolean; look: Look }[] = [
    { key: "serika", name: "serika dark", c: SERIKA, on: plain && look.palette !== "skin", look: { palette: "serika", colors: {} } },
    { key: "skin", name: T("скин"), c: skinPalette(), on: plain && look.palette === "skin", look: { palette: "skin", colors: {} } },
    ...book.themes.map(([name, bg, text, main]) => ({
      key: name, name: T(name), c: { bg, text, main }, on: theme === name, look: { ...look, colors: { bg, text, main } },
    })),
  ];
  const bad = weak(now);
  return (
    <section className="zen-colors" data-testid="zen-colors">
      <h3>{T("Цвета")}</h3>
      <div className="zen-themes" role="group" aria-label={T("Цвета")}>
        {tiles.map((x) => (
          <button key={x.key} type="button" data-theme={x.key} aria-pressed={x.on} onClick={() => onLook(x.look)}
            style={{ background: x.c.bg, color: x.c.text }}>{x.name}<i style={{ background: x.c.main }} /></button>
        ))}
      </div>
      <small>{T("Подстройка")}</small>
      {book.roles.map(([role, title, about]) => {
        const put = (v?: string) => {
          const next = { ...own };
          if (v) next[role] = v; else delete next[role];
          onLook({ ...look, colors: next });
        };
        return (
          <div className="zen-set-row" key={role} role="group" aria-label={T(title)}>
            <b>{T(title)}</b>
            <div className="zen-swatches">
              {book.swatches[role].map((c) => (
                <button key={c} type="button" data-color={`${role}:${c}`} aria-label={c} title={c} aria-pressed={now[role] === c}
                  style={{ background: c }} onClick={() => put(c)} />
              ))}
              <label className={own[role] && !book.swatches[role].includes(own[role]!) ? "on" : ""}>
                <input type="color" value={now[role]} data-pick={role} onChange={(e) => put(e.target.value)} />{T("свой цвет")}
              </label>
              {own[role] ? <button type="button" className="zen-reset" data-reset={role} onClick={() => put()}>{T("сбросить")}</button> : null}
            </div>
            <p>{T(about)}</p>
          </div>
        );
      })}
      {bad ? <p className="zen-weak" role="status">⚠ {T(book.weak[bad])}</p> : null}
    </section>
  );
}
