/** «Как это работает» — порт stamina/orion_guide.py; тексты — orionGuide.json (7 языков). */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getLang } from "../i18n";
import { useAgentWizard } from "./agentWizardStore";
import { aw } from "./agentWizardI18n";
import GUIDE from "./orionGuide.json";
import "./agentWizard.css";

type Pages = { title: string; text: string }[];
const DATA = GUIDE as Record<string, Pages>;

export default function OrionGuide({ onClose }: { onClose: () => void }) {
  const [at, setAt] = useState(0);
  const pages = DATA[getLang()] || DATA.en!;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.querySelector("button")?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return createPortal(
    <div className="aw-host" data-testid="orion-guide">
      <div className="aw-box aw-guide inst-panel" ref={box} role="dialog" aria-modal="true" aria-label={aw("how")}>
        <div className="aw-kicker">{aw("how")}</div>
        <div className="aw-guide-cols">
          <nav aria-label={aw("how")}>
            {pages.map((p, i) => (
              <button key={p.title} type="button" className={"hud-btn" + (i === at ? " amber" : "")} aria-current={i === at} onClick={() => setAt(i)}>
                {i + 1} · {p.title}
              </button>
            ))}
          </nav>
          <article>
            <h2>{pages[at]!.title}</h2>
            <p>{pages[at]!.text}</p>
          </article>
        </div>
        <div className="aw-foot">
          <button type="button" className="hud-btn amber" onClick={() => { onClose(); useAgentWizard.getState().show(); }}>🤖 {aw("title")}</button>
          <button type="button" className="hud-btn aw-later" onClick={onClose}>{aw("close")}</button>
        </div>
      </div>
    </div>,
    document.body, // раскладка кабины меняет position у своих детей
  );
}
