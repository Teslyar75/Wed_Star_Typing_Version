/** Отсек Терраформер: Ангар 12 роботов + Изометрическая стратегия. */
import { useEffect, useState } from "react";
import { t } from "../i18n";
import { registerGoHandler, setDeepRoute } from "../shell/routeStore";
import { loadSelectedRobotId, saveSelectedRobotId } from "./robots";
import { TerraformerBay } from "./TerraformerBay";
import { TerraformerStrategy } from "./TerraformerStrategy";
import "./terraformer.css";

type Sub = "bay" | "trainer";

export function TerraformerPanel() {
  const [sub, setSub] = useState<Sub>("bay");
  const [robotId, setRobotId] = useState<string>(() => loadSelectedRobotId());

  useEffect(() => {
    if (sub === "trainer") {
      setDeepRoute([
        { slug: "bay", label: t("terraformer_bay") },
        { slug: "trainer", label: t("terraformer_trainer") },
      ]);
    } else {
      setDeepRoute([{ slug: "bay", label: t("terraformer_bay") }]);
    }
  }, [sub]);

  useEffect(() => {
    registerGoHandler((slugs) => {
      const leaf = slugs[slugs.length - 1];
      if (leaf === "trainer") setSub("trainer");
      else setSub("bay");
    });
    return () => registerGoHandler(null);
  }, []);

  const handleSelectRobot = (id: string) => {
    setRobotId(id);
    saveSelectedRobotId(id);
  };

  return (
    <section className="tf-shell">
      <div className="card tf-head">
        <div>
          <h2 style={{ margin: 0 }}>{t("terraformer")}</h2>
          <span className="muted" style={{ fontSize: "0.82rem" }}>
            {sub === "bay"
              ? "Ангар · 12 моделей роботов (CEFR + S-серия)"
              : "Изометрическая стратегия · добыча, платформы и озеленение"}
          </span>
        </div>
        <div className="tf-head-actions">
          <button
            type="button"
            className={`btn ${sub === "bay" ? "primary" : ""}`}
            onClick={() => setSub("bay")}
          >
            🤖 {t("terraformer_bay")}
          </button>
          <button
            type="button"
            className={`btn ${sub === "trainer" ? "primary" : ""}`}
            onClick={() => setSub("trainer")}
          >
            🌍 {t("terraformer_trainer")}
          </button>
        </div>
      </div>

      {sub === "bay" ? (
        <TerraformerBay
          selectedId={robotId}
          onSelectRobot={handleSelectRobot}
          onLaunchStrategy={() => setSub("trainer")}
        />
      ) : (
        <TerraformerStrategy robotId={robotId} onBackToBay={() => setSub("bay")} />
      )}
    </section>
  );
}

export default TerraformerPanel;
