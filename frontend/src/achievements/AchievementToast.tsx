/** Новое достижение видно в любом разделе. Спрашиваем сервер при смене раздела и раз в полминуты. */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { PROGRESS_EVENT } from "../mobileModule/moduleBridge";
import { titleOf } from "./AchievementGrid";
import { checkNew, type Achievement } from "./api";

const EVERY = 30_000;
const SHOW = 8_000;

export default function AchievementToast({ pilot, tab, onOpen }: { pilot?: string; tab: string; onOpen: () => void }) {
  const [items, setItems] = useState<Achievement[]>([]);
  const busy = useRef(false);

  useEffect(() => {
    if (!pilot) return;
    let live = true;
    const ask = async () => {
      if (busy.current || document.hidden) return;
      busy.current = true;
      try {
        const got = (await checkNew()).new;
        if (live && got.length) setItems(got);
      } catch {
        /* нет связи: спросим в следующий раз, сервер ничего не забудет */
      } finally {
        busy.current = false;
      }
    };
    void ask();
    const timer = window.setInterval(() => void ask(), EVERY);
    window.addEventListener(PROGRESS_EVENT, ask);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener(PROGRESS_EVENT, ask);
    };
  }, [pilot, tab]);

  useEffect(() => {
    if (!items.length) return;
    const timer = window.setTimeout(() => setItems([]), SHOW);
    return () => clearTimeout(timer);
  }, [items]);

  if (!items.length) return null;
  const names = items.slice(0, 3).map((x) => (x.lang ? `${x.lang.toUpperCase()} · ` : "") + titleOf(x));
  // В корень страницы: сетка кабины растянула бы кнопку и сдвинула соседей.
  return createPortal(
    <button
      type="button"
      className="ach-toast"
      role="status"
      onClick={() => {
        setItems([]);
        onOpen();
      }}
    >
      ★ {t("ach_new").replace("{0}", names.join(", ") + (items.length > 3 ? "…" : ""))}
    </button>,
    document.body,
  );
}
