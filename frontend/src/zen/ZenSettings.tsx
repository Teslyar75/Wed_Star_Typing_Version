/** Настройки тренировки портала (десктоп: stamina/zen_settings.py). */
import { getLang } from "../i18n";
import ZenThemes, { type Look } from "./ZenThemes";
import type { Palette } from "./zenColors";
import type { ZenOpts } from "./zenEngine";
import { change, programOf, tr, withProgram, type Book } from "./zenOptions";

type Props = { book: Book; opts: ZenOpts; onChange: (o: ZenOpts) => void; look: Look; now: Palette; onLook: (l: Look) => void; onClose: () => void };

export default function ZenSettings({ book, opts, onChange, look, now: pal, onLook, onClose }: Props) {
  const T = (s: string) => tr(book, s, getLang());
  const now = programOf(book, opts);
  const about = book.programs.find((p) => p[0] === now)?.[2];
  return (
    <main className="zen-settings" data-testid="zen-settings">
      <div className="zen-set-head">
        <h2>{T("Настройки тренировки")}</h2>
        <button type="button" onClick={onClose}>esc - {T("назад к тесту")}</button>
      </div>
      <div className="zen-set-programs" role="group" aria-label={T("Готовая программа")}>
        <small>{T("Готовая программа")}</small>
        <div className="zen-set-choices">
          {book.programs.map(([id, title]) => (
            <button key={id} type="button" data-program={id} aria-pressed={id === now} onClick={() => onChange(withProgram(book, opts, id))}>{T(title)}</button>
          ))}
        </div>
        <p>{about ? T(about) : "\u00a0"}</p>
      </div>
      <ZenThemes book={book.colors} T={T} look={look} now={pal} onLook={onLook} />
      <div className="zen-set-groups">
        {book.groups.map(([title, rows]) => (
          <section key={title}>
            <h3>{T(title)}</h3>
            {rows.map(([key, name, text, choices]) => (
              <div className="zen-set-row" key={key} role="group" aria-label={T(name)}>
                <b>{T(name)}</b>
                <div className="zen-set-choices">
                  {choices.map(([v, label]) => (
                    <button key={String(v)} type="button" data-opt={`${key}:${v}`} aria-pressed={opts[key] === v} onClick={() => onChange(change(opts, key, v))}>{T(label)}</button>
                  ))}
                </div>
                <p>{T(text)}</p>
              </div>
            ))}
          </section>
        ))}
      </div>
    </main>
  );
}
