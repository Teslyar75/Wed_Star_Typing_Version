/** Окно «Убрать лишнее»: находки с галочками. Что убрать, решает читатель. */
import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import Overlay from "../shell/Overlay";
import { findExtras, type TrimPlan, type TrimSource } from "./bookTrim";

type Props = {
  source: TrimSource;
  onClose: () => void;
  /** Убрать выбранное. Ошибку показывает окно. */
  onApply: (ranges: [number, number][]) => Promise<void>;
};

export default function TrimModal({ source, onClose, onApply }: Props) {
  const [plan, setPlan] = useState<TrimPlan | null>(null);
  const [picked, setPicked] = useState<boolean[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [skip, setSkip] = useState(false);
  const src = useRef(source);

  useEffect(() => {
    const ac = new AbortController();
    const show = (p: TrimPlan) => {
      setPlan(p);
      setPicked(p.items.map((x) => x.sure));
    };
    void (async () => {
      try {
        show(await findExtras(src.current, !skip, ac.signal));
      } catch {
        if (ac.signal.aborted) return;
        try {
          show(await findExtras(src.current, false, ac.signal)); // ответ ИИ не дошёл — по признакам
        } catch {
          if (!ac.signal.aborted) setError(t("trim_error"));
        }
      }
    })();
    return () => ac.abort();
  }, [skip]);

  const words = plan ? plan.items.reduce((n, x, i) => n + (picked[i] ? x.words : 0), 0) : 0;
  const apply = async () => {
    if (!plan) return;
    setBusy(true);
    setError("");
    try {
      await onApply(plan.items.flatMap((x, i) => (picked[i] ? x.ranges : [])));
    } catch {
      setError(t("trim_error"));
      setBusy(false);
    }
  };

  return (
    <Overlay className="gut-overlay" aria-label={t("trim_title")}>
      <div className="lib-dlg inst-panel" data-testid="trim-dialog" onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <h3 className="route-title">✦ {t("trim_title")}</h3>
        {error ? <p role="alert">{error}</p> : null}
        {!plan && !error ? (
          <>
            <p role="status">{t("trim_wait")}</p>
            <div className="lib-dlg-acts">
              <button type="button" className="hud-btn amber" disabled={skip} onClick={() => setSkip(true)}>{t("trim_skip")}</button>
              <button type="button" className="hud-btn" autoFocus onClick={onClose}>{t("gut_nav_back")}</button>
            </div>
          </>
        ) : null}
        {plan ? (
          <>
            <p className="muted">
              {plan.by === "ai" ? t("trim_by_ai").replace("{0}", () => plan.agent || t("trim_agent")) : t("trim_by_rules")}
            </p>
            {plan.items.length ? (
              <ul className="trim-list">
                {plan.items.map((x, i) => (
                  <li key={`${x.kind}-${x.ranges[0]?.[0]}`}>
                    <label>
                      <input type="checkbox" checked={!!picked[i]} onChange={() => setPicked((p) => p.map((v, k) => (k === i ? !v : v)))} />
                      <strong>{t(x.kind === "title" ? "trim_kind_title" : `trim_${x.kind}`)}</strong>
                      <span className="muted">{x.words} {t("lib_words_short")}</span>
                    </label>
                    <p className="muted">{x.preview}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p>{t("trim_clean")}</p>
            )}
            <div className="lib-dlg-acts">
              {plan.items.length ? (
                <button type="button" className="hud-btn ok" disabled={busy || !words} onClick={() => void apply()}>
                  {t("trim_apply")} · {words} {t("lib_words_short")}
                </button>
              ) : null}
              <button type="button" className="hud-btn" autoFocus onClick={onClose}>{t("gut_nav_back")}</button>
            </div>
            {"textId" in source && plan.items.length ? <p className="muted">{t("trim_keep")}</p> : null}
          </>
        ) : null}
      </div>
    </Overlay>
  );
}
