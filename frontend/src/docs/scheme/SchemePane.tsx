/** Загрузка источника схемы и нужный редактор. Отдельный кусок сборки: открывается только по требованию. */
import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { docsApi } from "../docsApi";
import FlowEditor from "./FlowEditor";
import { translated } from "./names";
import SiteEditor from "./SiteEditor";
import type { Block, Scheme } from "./types";

export default function SchemePane({ docId, schemeKey, start, onChange, onClose, onExport }: {
  docId: number;
  schemeKey: string;
  /** Ещё не сохранённая правка: важнее того, что лежит на сервере. */
  start: Scheme | null;
  onChange: (data: Scheme) => void;
  onClose?: () => void;
  onExport: (kind: "png" | "svg" | "zip") => void;
}) {
  const [data, setData] = useState<Scheme | null>(start);
  const [blocks, setBlocks] = useState<Record<string, Block>>({});
  const [failed, setFailed] = useState(false);
  // ключ после каждого сохранения новый, но редактор тот же: загружаем один раз
  const [first] = useState(schemeKey);
  useEffect(() => {
    let live = true;
    if (!start) docsApi.scheme(docId, first).then((d) => live && setData(d), () => live && setFailed(true));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, first]);
  const site = data?.kind === "site";
  useEffect(() => {
    if (!site) return;
    let live = true;
    docsApi.schemeTemplates().then((r) => live && setBlocks(Object.fromEntries(Object.entries(r.blocks).map(([k, b]) => [k, translated(b)]))), () => undefined);
    return () => {
      live = false;
    };
  }, [site]);

  if (failed) {
    return (
      <div className="docs-empty">
        {t("Схема не открылась")}{" "}
        {onClose ? <button type="button" className="btn" onClick={onClose}>{t("◀ К ТЕКСТУ")}</button> : null}
      </div>
    );
  }
  if (!data) return <div className="docs-empty" aria-busy>…</div>;
  return data.kind === "flow"
    ? <FlowEditor data={data} onChange={onChange} onClose={onClose} onExport={onExport} />
    : <SiteEditor data={data} blocks={blocks} onChange={onChange} onClose={onClose} onExport={onExport} />;
}
