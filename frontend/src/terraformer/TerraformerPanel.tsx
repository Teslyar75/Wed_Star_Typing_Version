/** Отсек «ТЕРРАФОРМЕР»: ангар (bay) + стратегия (trainer). Порт stamina/terraformer_bay.py + trainer. */
import { useEffect, useState } from "react";
import { t } from "../i18n";
import { registerGoHandler, setDeepRoute } from "../shell/routeStore";

type ViewId = "bay" | "trainer";

const VIEWS: { id: ViewId; titleKey: string; subKey: string }[] = [
  { id: "bay", titleKey: "terraformer_bay", subKey: "terraformer_bay_sub" },
  { id: "trainer", titleKey: "terraformer_trainer", subKey: "terraformer_trainer_sub" },
];

function Preview({ view }: { view: ViewId }) {
  return (
    <div className={`terraformer-prev view-${view}`} aria-hidden>
      <svg viewBox="0 0 200 90" preserveAspectRatio="xMidYMid meet">
        {view === "bay" && (
          <>
            <rect x="60" y="20" width="80" height="50" rx="4" fill="currentColor" opacity="0.15" />
            <circle cx="100" cy="45" r="18" fill="currentColor" opacity="0.3" />
            <path d="M100 30 L100 40 M90 35 L110 35 M90 45 L110 45 M90 55 L110 55" stroke="currentColor" strokeWidth="2" opacity="0.5" />
          </>
        )}
        {view === "trainer" && (
          <>
            <rect x="10" y="10" width="180" height="70" fill="currentColor" opacity="0.08" />
            {Array.from({ length: 5 }, (_, r) =>
              Array.from({ length: 8 }, (_, c) => (
                <rect
                  key={`${r}-${c}`}
                  x={15 + c * 22}
                  y={15 + r * 12}
                  width="18"
                  height="10"
                  fill="currentColor"
                  opacity={0.1 + r * 0.1}
                />
              )),
            )}
            <circle cx="100" cy="75" r="8" fill="currentColor" opacity="0.4" />
            <path d="M100 75 L100 55 M95 60 L105 60" stroke="currentColor" strokeWidth="2" opacity="0.6" />
          </>
        )}
      </svg>
    </div>
  );
}

export default function TerraformerPanel() {
  const [active, setActive] = useState<ViewId | null>(null);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (active) {
      const v = VIEWS.find((x) => x.id === active);
      setDeepRoute([
        { slug: "bay", label: t("terraformer_bay") },
        { slug: active, label: v ? t(v.titleKey) : active },
      ]);
    } else {
      setDeepRoute([{ slug: "bay", label: t("terraformer_bay") }]);
    }
  }, [active]);

  useEffect(() => {
    registerGoHandler((slugs) => {
      const leaf = slugs[slugs.length - 1];
      if (!leaf || leaf === "bay") {
        setActive(null);
        return;
      }
      if (leaf === "trainer") setActive(leaf);
    });
    return () => registerGoHandler(null);
  }, []);

  const backToBay = () => {
    setActive(null);
    setMsg("");
  };

  if (active === "trainer") {
    return (
      <section className="terraformer terraformer-trainer" data-nav-lock aria-label={msg || undefined}>
        <div className="trainer-placeholder">
          <h3>{t("terraformer_trainer")}</h3>
          <p className="muted">{t("terraformer_trainer_coming")}</p>
          <button type="button" className="hud-btn" onClick={backToBay}>
            ← {t("terraformer_back_to_bay")}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="terraformer terraformer-bay">
      <header className="terraformer-head">
        <h2 className="route-title terraformer-title">{t("terraformer")}</h2>
        <p className="muted terraformer-sub">{t("terraformer_blurb_full")}</p>
      </header>

      <div className="terraformer-grid" data-nav-group="terraformer-views">
        {VIEWS.map((v) => (
          <article key={v.id} className="inst-panel terraformer-card">
            <div className="lab">{t(v.subKey)}</div>
            <h3 className="terraformer-view-title">{t(v.titleKey)}</h3>
            <p className="terraformer-blurb">{t(`${v.id}_blurb`)}</p>
            <Preview view={v.id} />
            <button type="button" className="hud-btn terraformer-open-btn" onClick={() => setActive(v.id)}>
              ▶ {t("terraformer_open")}
            </button>
          </article>
        ))}
      </div>

      <p className="muted terraformer-foot">{t("terraformer_controls")}</p>
    </section>
  );
}