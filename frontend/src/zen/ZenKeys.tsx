/** Клавиатура под текстом портала: следующая клавиша и вспышка нужной при ошибке. */
import { memo, useEffect, useState } from "react";
import { FINGER_COLORS, HOME_BUMPS, keyLabel, MOD_FINGER, ROWS } from "../typing/layouts";

type Props = { lang: string; next: string | null; flash: { key: string | null; n: number } };

function ZenKeys({ lang, next, flash }: Props) {
  const [lit, setLit] = useState<string | null>(null);
  useEffect(() => {
    if (!flash.n) return;
    setLit(flash.key);
    const id = window.setTimeout(() => setLit(null), 220);
    return () => clearTimeout(id);
  }, [flash]);
  return (
    <div className="zen-keys" aria-hidden data-next={next ?? ""}>
      {ROWS.map((row, i) => (
        <div key={i}>
          {row.map(([id, en, ru, width, finger]) => (
            <span key={id} className={`${id === next ? "next" : ""}${id === lit ? " miss" : ""}${HOME_BUMPS.has(id) ? " bump" : ""}`}
              style={{ flexGrow: width, borderColor: finger === MOD_FINGER ? undefined : `${FINGER_COLORS[finger]}66` }}>
              {keyLabel(id, en, ru, lang)}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

export default memo(ZenKeys);
