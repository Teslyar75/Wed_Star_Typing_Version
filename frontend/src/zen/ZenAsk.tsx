import { useState } from "react";

/** Вопрос или справка внутри портала. Окна браузера (prompt, alert) здесь нельзя: они выбивают из полного экрана. */
export type Ask = { text: string; value?: string; onOk?: (v: string) => void };

export default function ZenAsk({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const [v, setV] = useState(ask.value ?? "");
  const ok = () => { onClose(); ask.onOk?.(v.trim()); };
  return (
    <div className="zen-ask" role="dialog" aria-modal="true" aria-label={ask.text} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form onSubmit={(e) => { e.preventDefault(); ok(); }}>
        <p>{ask.text}</p>
        {ask.onOk ? <input autoFocus value={v} onChange={(e) => setV(e.target.value)} onFocus={(e) => e.target.select()} spellCheck={false} autoComplete="off" aria-label={ask.text} /> : null}
        <div><button type="submit" autoFocus={!ask.onOk}>enter ✓</button>{ask.onOk ? <button type="button" onClick={onClose}>esc ✕</button> : null}</div>
      </form>
    </div>
  );
}
