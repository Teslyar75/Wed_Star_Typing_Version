/** Терраформер: отсек (ангар) и тренажёр. Тренажёр грузится отдельным файлом — только при высадке. */
import { lazy, Suspense, useEffect, useState } from "react";
import { openPlace, usePlace } from "../shell/place";
import { calmBackground } from "../fx/pacer";
import { t } from "../i18n";
import { registerGoHandler, setDeepRoute } from "../shell/routeStore";
import { TerraformerBay } from "./TerraformerBay";

import "./terraformer.css";

const TerraformerStrategy = lazy(() => import("./TerraformerStrategy").then((m) => ({ default: m.TerraformerStrategy })));

type Sub = "bay" | "trainer";

export function TerraformerPanel() {
  const [sub, setSub] = useState<Sub>("bay");

  usePlace("terraformer", ([line]) => {
    setSub("bay");
    openPlace("robots", [line!]);
  });

  // Пока открыт терраформер, живой фон стоит: процессор — игре.
  useEffect(() => calmBackground(), []);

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

  return (
    <section className="tf-shell">
      {sub === "bay" ? (
        <>
          <h2 className="tf-title">{t("ЗАГРУЗКА ТЕРРАФОРМЕРА")}</h2>
          <TerraformerBay onLaunch={() => setSub("trainer")} />
        </>
      ) : (
        <Suspense fallback={<div className="card tf-loading">…</div>}>
          <TerraformerStrategy onBackToBay={() => setSub("bay")} />
        </Suspense>
      )}
    </section>
  );
}

export default TerraformerPanel;
