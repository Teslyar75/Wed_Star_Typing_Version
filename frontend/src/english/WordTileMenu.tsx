/** Бургер плитки набора: на склад и обратно в список набора.
 *  Меню в портале: плитка режется clip-path и иначе съедает выпадающий список. */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";

type Props = {
  wordId: number;
  onChanged?: () => void;
};

async function post(url: string, body: unknown): Promise<Record<string, unknown> | null> {
  const r = await fetch(url, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) return null;
  return (await r.json()) as Record<string, unknown>;
}

export default function WordTileMenu({ wordId, onChanged }: Props) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [box, setBox] = useState<{ left: number; top: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!note) return;
    const id = window.setTimeout(() => setNote(""), 2500);
    return () => window.clearTimeout(id);
  }, [note]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      const n = e.target as Node | null;
      if (root.current?.contains(n)) return;
      if (n instanceof Element && n.closest(".en-sm-burger")) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const place = (btn: HTMLButtonElement) => {
    const r = btn.getBoundingClientRect();
    setBox({ left: Math.max(8, r.right - 180), top: r.bottom + 4 });
  };

  return (
    <div className="en-sm-burger-wrap" ref={root}>
      <button
        type="button"
        className="en-sm-act menu"
        aria-expanded={open}
        aria-haspopup="menu"
        title={t("en_wh_menu")}
        onClick={(e) => {
          e.stopPropagation();
          place(e.currentTarget);
          setOpen((v) => !v);
        }}
      >
        ☰
      </button>
      {open && box
        ? createPortal(
            <div className="en-sm-burger" role="menu" style={{ left: box.left, top: box.top }}>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void (async () => {
                    const j = await post("/api/english/known", { word_id: wordId, known: true });
                    setNote(j?.wh_state === "shelf" ? t("en_wh_sent") : t("en_wh_no_examples"));
                    setOpen(false);
                    onChanged?.();
                  })();
                }}
              >
                {t("en_wh_to_shelf")}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void (async () => {
                    const j = await post("/api/english/warehouse/move", { word_id: wordId, state: "set" });
                    setNote(j ? t("en_wh_back_set") : t("en_wh_no_examples"));
                    setOpen(false);
                    onChanged?.();
                  })();
                }}
              >
                {t("en_wh_to_set")}
              </button>
            </div>,
            document.body,
          )
        : null}
      {note && box
        ? createPortal(
            <div className="en-sm-burger-note" style={{ left: box.left, top: box.top }}>
              {note}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
