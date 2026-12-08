/** Справка F2 — панель `vim_ref_panel.py`: темы, клавиши, карточка, честность пометок.
 * Данные приходят из общей базы (`/api/lounge/trainers/vim/references`).
 */
import { useMemo, useState } from "react";
import { t } from "../../i18n";
import "./vim.css";

export type VimCommand = {
  cmd: string;
  desc: string;
  example?: string;
  sim?: boolean | "partial";
  seq?: string[];
  lesson?: string;
};

export type VimTopic = {
  id: string;
  title: string;
  blurb?: string;
  theory?: string[];
  commands: VimCommand[];
};

type Props = {
  topics: VimTopic[];
  onClose: () => void;
  /** Кнопка «К уроку»: перейти в урок, где клавиша отрабатывается. */
  onOpenLesson?: (lessonId: string) => void;
};

function statusOf(cmd: VimCommand): { label: string; cls: string } {
  if (cmd.sim === true) return { label: t("vim_sim_yes"), cls: "yes" };
  if (cmd.sim === "partial") return { label: t("vim_sim_partial"), cls: "partial" };
  return { label: t("vim_sim_no"), cls: "no" };
}

export default function VimReference({ topics, onClose, onOpenLesson }: Props) {
  const [topicId, setTopicId] = useState(topics[0]?.id ?? "");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);

  const topic = useMemo(
    () => topics.find((item) => item.id === topicId) ?? topics[0],
    [topics, topicId],
  );

  const commands = useMemo(() => {
    const list = topic?.commands ?? [];
    const needle = query.trim().toLowerCase();
    if (!needle) return list;
    return list.filter(
      (cmd) =>
        cmd.cmd.toLowerCase().includes(needle) ||
        cmd.desc.toLowerCase().includes(needle) ||
        (cmd.example ?? "").toLowerCase().includes(needle),
    );
  }, [topic, query]);

  const current = commands[Math.min(selected, Math.max(0, commands.length - 1))];

  return (
    <div className="vim-ref" role="dialog" aria-label={t("vim_reference_title")}>
      <header className="vim-ref-head">
        <h3>{t("vim_reference_title")}</h3>
        <span className="muted vim-ref-hint">{t("vim_reference_hint")}</span>
        <button type="button" className="hud-btn amber" onClick={onClose}>
          {t("vim_reference_close")}
        </button>
      </header>

      <div className="vim-ref-body">
        <nav className="vim-ref-topics" aria-label={t("vim_topics")}>
          <div className="vim-ref-label">{t("vim_topics")}</div>
          {topics.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`vim-ref-topic${item.id === topic?.id ? " active" : ""}`}
              onClick={() => {
                setTopicId(item.id);
                setSelected(0);
              }}
            >
              {item.title}
            </button>
          ))}
        </nav>

        <section className="vim-ref-keys">
          <div className="vim-ref-label-row">
            <span className="vim-ref-label">{t("vim_keys")}</span>
            <input
              className="hud-input vim-ref-search"
              value={query}
              placeholder={t("vim_search")}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelected(0);
              }}
            />
          </div>

          {(topic?.theory ?? []).map((line) => (
            <p key={line} className="vim-ref-theory muted">
              {line}
            </p>
          ))}

          <ul className="vim-ref-list">
            {commands.map((cmd, index) => {
              const status = statusOf(cmd);
              return (
                <li key={`${cmd.cmd}-${index}`}>
                  <button
                    type="button"
                    className={`vim-ref-key${index === selected ? " active" : ""}`}
                    onClick={() => setSelected(index)}
                  >
                    <span className="vim-ref-cmd">{cmd.cmd}</span>
                    <span className={`vim-ref-status ${status.cls}`}>{status.label}</span>
                  </button>
                </li>
              );
            })}
            {!commands.length && <li className="muted vim-ref-empty">{t("vim_nothing_found")}</li>}
          </ul>
        </section>

        <aside className="vim-ref-card">
          <div className="vim-ref-label">{t("vim_key")}</div>
          {current ? (
            <>
              <div className="vim-ref-card-cmd">{current.cmd}</div>
              <p className="vim-ref-card-desc">{current.desc}</p>
              {current.example && <pre className="vim-ref-example">{current.example}</pre>}
              <div className={`vim-ref-status ${statusOf(current).cls}`}>{statusOf(current).label}</div>
              {current.lesson && onOpenLesson && (
                <button
                  type="button"
                  className="hud-btn"
                  onClick={() => onOpenLesson(current.lesson!)}
                >
                  {t("vim_to_lesson")}
                </button>
              )}
            </>
          ) : (
            <p className="muted">{t("vim_nothing_found")}</p>
          )}
        </aside>
      </div>
    </div>
  );
}
