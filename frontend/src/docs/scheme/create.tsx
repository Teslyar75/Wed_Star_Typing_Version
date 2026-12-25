/** Меню «новая схема» и окно «Схема из списка» — общие для списка документов и редактора. */
import { useState } from "react";
import { t } from "../../i18n";
import { docsApi, type SchemeTemplate } from "../docsApi";
import { Dialog } from "./Dialog";
import type { MenuItem } from "./Menu";
import { exampleSteps, tr, translated } from "./names";
import type { Scheme } from "./types";
import { fitHeight } from "./scene";

export const MARKS: Record<string, string> = { flow: "◇ ", site: "▤ " };

const empty = (kind: "flow" | "site"): Scheme =>
  kind === "flow" ? { v: 1, kind, nodes: [], edges: [] } : { v: 1, kind, accent: "blue", pages: [{ id: "p1", name: t("Главная"), blocks: [] }] };

/** После перевода надпись может стать длиннее — фигура подрастает. */
function ready(data: Scheme): Scheme {
  const d = translated(data);
  if (d.kind === "flow") for (const n of d.nodes) n.h = fitHeight(n);
  return d;
}

export function schemeItems(templates: SchemeTemplate[], make: (data: Scheme, name: string) => void, steps: () => void): MenuItem[] {
  const group = (kind: "flow" | "site", name: string, blank: string): MenuItem[] => [
    { label: MARKS[kind] + name, head: true },
    { label: blank, id: `scheme-new-${kind}`, run: () => make(empty(kind), name) },
    ...templates.filter((x) => x.kind === kind).map((x) => ({ label: tr(x.label), id: `scheme-tpl-${x.id}`, run: () => make(ready(x.data), tr(x.label)) })),
  ];
  return [
    ...group("flow", t("Блок-схема"), t("Пустая")),
    { label: t("Из списка шагов…"), id: "scheme-steps", run: steps },
    ...group("site", t("Макет сайта"), t("Пустой")),
  ];
}

export function StepsDialog({ onDone, onClose }: { onDone: (data: Scheme) => void; onClose: () => void }) {
  const [text, setText] = useState(exampleSteps);
  const [error, setError] = useState("");
  const build = async () => {
    try {
      const { data } = await docsApi.fromSteps(text);
      if (data.kind === "flow" && data.nodes.length) {
        onDone(data);
        return;
      }
    } catch {
      /* сообщение ниже */
    }
    setError(t("Напишите хотя бы один шаг (и не больше {0})").replace("{0}", "1000"));
  };
  return (
    <Dialog title={t("Схема из списка")} onClose={onClose} wide>
      <p>{t("Каждая строка — шаг. Строка со знаком вопроса — условие, под ним с отступом ветки «да: …» и «нет: …». «-> Название шага» ведёт стрелку к этому шагу.")}</p>
      <textarea data-first data-testid="steps-text" value={text} spellCheck={false} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && void build()} />
      <p role="alert">{error}</p>
      <div className="sch-row">
        <button type="button" className="btn" data-testid="steps-build" onClick={() => void build()}>{t("ПОСТРОИТЬ  Ctrl+Enter")}</button>
        <button type="button" className="btn ghost" onClick={onClose}>{t("ОТМЕНА")}</button>
      </div>
    </Dialog>
  );
}
