/**
 * Вкладки отсека языка: шесть групп и страницы открытой группы (десктоп — stamina/english/screen.py, GROUPS).
 * «Настройки» — значок ⚙ у поиска.
 */
import { useRef, type ReactNode } from "react";
import { t } from "../i18n";

export const PAGE_GROUPS: { id: string; labelKey: string; pages: string[] }[] = [
  { id: "today", labelKey: "lang_group_today", pages: ["overview", "lessons", "practice", "reading", "review"] },
  { id: "path", labelKey: "lang_group_path", pages: ["path"] },
  { id: "drills", labelKey: "lang_group_drills", pages: ["drills"] },
  { id: "words", labelKey: "lang_group_words", pages: ["sets", "warehouse", "lists", "book"] },
  { id: "grammar", labelKey: "en_grammar_tab", pages: ["grammar", "phrasal-verbs", "word-formation"] },
  { id: "log", labelKey: "en_log", pages: ["log"] },
];

type Props = {
  /** страницы, которые есть у этого языка */
  ids: readonly string[];
  page: string;
  label: (id: string) => string;
  onGo: (id: string) => void;
  /** сколько карточек ждёт сегодня */
  due?: number;
  /** префикс data-атрибутов: en → data-en-nav, lang → data-lang-nav */
  attr: "en" | "lang";
  lead?: ReactNode;
};

export default function PageGroups({ ids, page, label, onGo, due = 0, attr, lead }: Props) {
  const last = useRef<Record<string, string>>({});
  const group = PAGE_GROUPS.find((g) => g.pages.includes(page));
  if (group) last.current[group.id] = page;
  const pages = group ? group.pages.filter((p) => ids.includes(p)) : [];
  const nav = `data-${attr}-nav`;
  return (
    <>
      {lead}
      <div className={`bridge-actions ${attr}-nav`}>
        {PAGE_GROUPS.map((g) => {
          const base = t(g.labelKey);
          return (
            <button
              key={g.id}
              type="button"
              data-lang-group={g.id}
              aria-expanded={g === group}
              className={`hud-btn ${g === group ? "active on" : ""}`}
              onClick={() => onGo(last.current[g.id] ?? g.pages[0])}
            >
              {g.id === "today" && due > 0 ? `${base} (${due})` : base}
            </button>
          );
        })}
        {pages.length > 1 && (
          <div className="lang-group-pages" role="group" aria-label={group && t(group.labelKey)}>
            {pages.map((p) => (
              <button
                key={p}
                type="button"
                {...{ [nav]: p }}
                aria-current={p === page ? "page" : undefined}
                className={`hud-btn ${p === page ? "amber" : ""}`}
                onClick={() => onGo(p)}
              >
                {p === "grammar" ? t("lang_rules") : label(p)}
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

export function SettingsGear({ page, onGo, attr }: { page: string; onGo: (id: string) => void; attr: "en" | "lang" }) {
  const title = t("en_settings");
  return (
    <button
      type="button"
      {...{ [`data-${attr}-nav`]: "settings" }}
      className={`hud-btn lang-gear ${page === "settings" ? "amber" : ""}`}
      title={title}
      aria-label={title}
      onClick={() => onGo("settings")}
    >
      ⚙
    </button>
  );
}
