/** История треков приёмника: название — ссылка на поиск YouTube (десктоп: stamina/radio/screen.py). */
import { useEffect, useState } from "react";
import { t } from "../i18n";
import { youtubeUrl } from "./youtube";

type Props = {
  history: string[];
  /** Что искать, если трек в списке не выбран: текущий трек, иначе теги или имя станции. */
  current: string;
};

export default function TrackHistory({ history, current }: Props) {
  const [selected, setSelected] = useState("");
  const [status, setStatus] = useState("");

  // Пришёл новый трек — список перерисован, выбор снят (как на десктопе).
  useEffect(() => setSelected(""), [history]);

  const title = selected || current;

  const open = (features?: string) => {
    if (!title) {
      setStatus(t("Нет названия трека для YouTube"));
      return;
    }
    window.open(youtubeUrl(title), "_blank", features ? `noopener,${features}` : "noopener");
    setStatus(t("Открыто на YouTube: {0}").replace("{0}", () => title.slice(0, 60)));
  };

  const copy = async () => {
    if (!title) {
      setStatus(t("Нет названия трека для ссылки"));
      return;
    }
    try {
      await navigator.clipboard.writeText(youtubeUrl(title));
      setStatus(`${t("Ссылка YouTube скопирована")} · ${youtubeUrl(title)}`);
    } catch {
      setStatus(t("Буфер обмена недоступен"));
    }
  };

  return (
    <>
      <div className="lab radio-hist-lab">{t("radio_history")}</div>
      <ul className="radio-history">
        {history.length === 0 && <li className="muted">—</li>}
        {history.map((tr, i) => (
          <li key={`${tr}-${i}`} className={tr === selected ? "on" : undefined}>
            <a href={youtubeUrl(tr)} target="_blank" rel="noopener noreferrer" onClick={() => setSelected(tr)}>
              {tr}
            </a>
          </li>
        ))}
      </ul>
      <div className="lab radio-hist-lab">{t("YOUTUBE")}</div>
      <div className="radio-yt">
        <button type="button" className="hud-btn danger" onClick={() => open()}>
          {t("▶ YOUTUBE")}
        </button>
        <button type="button" className="hud-btn" onClick={() => open("popup,width=960,height=640")}>
          {t("ОКНО")}
        </button>
        <button type="button" className="hud-btn" onClick={() => void copy()}>
          {t("КОПИРОВАТЬ ССЫЛКУ")}
        </button>
      </div>
      <p className="muted radio-yt-status" role="status">{status}</p>
    </>
  );
}
