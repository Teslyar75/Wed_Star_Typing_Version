/** «Магазин»: полки с карточками и страница приложения — порт stamina/shop/screen.py. */
import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import QR from "../mobileModule/phoneApps.json";
import { MODULES, usePhone } from "../mobileModule/mobileModuleStore";
import { QrCode } from "../mobileModule/PhoneDialog";
import { usePlace } from "../shell/place";
import { CATALOG, iconOf, linkOf, phoneId, priceOf, say, shotsOf, st, type ShopApp } from "./catalog";
import "./shop.css";

export default function ShopPanel() {
  const [open, setOpen] = useState<string>("all");
  const top = useRef<HTMLElement>(null);
  const app = CATALOG.apps.find((a) => a.id === open);
  usePlace("shop", ([id]) => setOpen(id ?? "all"));
  useEffect(() => {
    if (top.current) top.current.scrollTop = 0;
  }, [open]);
  useEffect(() => {
    if (!app) return;
    const back = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("[aria-modal='true']")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setOpen("all");
    };
    window.addEventListener("keydown", back, true);
    return () => window.removeEventListener("keydown", back, true);
  }, [app]);

  return (
    <section className="shop" ref={top} data-testid="shop">
      <header className="shop-top">
        {app ? <button type="button" className="hud-btn" onClick={() => setOpen("all")}>{st("back")}</button> : null}
        <h2 className="route-title">{st("title")}</h2>
      </header>
      {app ? <Product key={app.id} app={app} /> : (
        <>
          <p className="muted">{st("lead")}</p>
          {CATALOG.kinds.map((kind) => {
            const apps = CATALOG.apps.filter((a) => a.kind === kind.id);
            return apps.length ? (
              <div key={kind.id} data-shelf={kind.id}>
                <h3 className="shop-shelf">{say(kind.title)}</h3>
                <div className="shop-grid" data-nav-group="shop">
                  {apps.map((a) => <Card key={a.id} app={a} onOpen={() => setOpen(a.id)} />)}
                </div>
              </div>
            ) : null;
          })}
        </>
      )}
    </section>
  );
}

function Head({ app }: { app: ShopApp }) {
  return (
    <div className="shop-head">
      <img className="shop-icon" src={iconOf(app)} alt="" width="96" height="96" />
      <div>
        <h3>{say(app.title)}</h3>
        <p className="shop-meta">{[app.name, ...app.platforms, priceOf(app)].join(" · ")}</p>
        <p>{say(app.tagline)}</p>
      </div>
    </div>
  );
}

function Card({ app, onOpen }: { app: ShopApp; onOpen: () => void }) {
  const phone = phoneId(app);
  return (
    <article className={`inst-panel shop-card shop-${app.color.toLowerCase()}`} data-shop-app={app.id}>
      <div className="shop-card-open" onClick={onOpen}>
        <Head app={app} />
        <div className="shop-shots">
          {shotsOf(app).map((src) => <img key={src} src={src} alt="" loading="lazy" width="468" height="960" />)}
        </div>
      </div>
      <div className="shop-keys">
        <button type="button" className="hud-btn amber" onClick={onOpen}>{st("details")}</button>
        {phone ? <button type="button" className="hud-btn" onClick={() => usePhone.getState().show(phone)}>{st("phone")}</button>
          : <a className="hud-btn" href={linkOf(app)} target="_blank" rel="noopener noreferrer">{st("download")}</a>}
      </div>
    </article>
  );
}

function Product({ app }: { app: ShopApp }) {
  const phone = phoneId(app);
  const [zoom, setZoom] = useState<string | null>(null);
  const facts: [string, string][] = [[st("system"), app.platforms.join(", ")], [st("price"), priceOf(app)]];
  if (app.size_mb) facts.push([st("size"), st("mb", app.size_mb)]);
  facts.push([st("app_lang"), st((app.ui_langs ?? 7) === 7 ? "langs7" : "lang_ru")]);
  return (
    <article className={`shop-product shop-${app.color.toLowerCase()}`} data-shop-page={app.id}>
      <Head app={app} />
      <div className="shop-cols">
        <div className="shop-main">
          <div className="shop-shots">
            {shotsOf(app).map((src, i) => (
              <button key={src} type="button" title={st("zoom")} aria-label={`${st("zoom")}: ${st("shot", i + 1)}`} onClick={() => setZoom(src)}>
                <img src={src} alt={st("shot", i + 1)} width="468" height="960" />
              </button>
            ))}
          </div>
          <p>{say(app.about)}</p>
          <h4>{st("features")}</h4>
          <ul>{app.features.map((f) => <li key={f.en}>{say(f)}</li>)}</ul>
          <h4>{st("about")}</h4>
          <dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          {app.note ? <p className="muted">{say(app.note)}</p> : null}
        </div>
        <aside className="inst-panel shop-get">
          <h4>{st("install")}</h4>
          {phone ? (
            <>
              <QrCode {...QR[phone]} />
              <ol>
                <li>{t("phone_step1")}</li>
                <li>{t("phone_step2")}</li>
                <li>{t("phone_step3")}</li>
              </ol>
              <button type="button" className="hud-btn ok" onClick={() => MODULES[phone].store.getState().openModule()}>{st("try_here")}</button>
            </>
          ) : null}
          <a className="hud-btn" href={linkOf(app)} target="_blank" rel="noopener noreferrer">{phone ? t("phone_open") : st("download")}</a>
        </aside>
      </div>
      {zoom ? <Zoom src={zoom} onClose={() => setZoom(null)} /> : null}
    </article>
  );
}

function Zoom({ src, onClose }: { src: string; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => box.current?.showModal?.(), []);
  return (
    <dialog ref={box} className="shop-zoom" aria-modal="true" onClose={onClose} onClick={onClose}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      <button type="button" autoFocus aria-label={t("close")}><img src={src} alt="" width="468" height="960" /></button>
    </dialog>
  );
}
