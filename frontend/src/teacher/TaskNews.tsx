/** «Задания (2)» в разделе языков и сообщение, когда учитель выдал или вернул задание. */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { P, api, openLog } from "./api";
import { tt } from "./texts";
import "./teacher.css";

type Count = { open: number; latest: number };
const EVERY = 180_000;
const SHOW = 10_000;

export function TasksLink() {
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    api<Count>(P + "count").then((r) => live && setN(r.open)).catch(() => undefined);
    return () => void (live = false);
  }, []);
  if (!n) return null;
  return (
    <button type="button" className="hud-btn amber" data-tch="link" onClick={() => openLog("tasks")}>
      {tt("tasks_n", n)}
    </button>
  );
}

export default function TaskNews({ pilot }: { pilot?: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!pilot) return;
    let live = true;
    const key = `st_task_seen:${pilot}`;
    const ask = async () => {
      if (document.hidden) return;
      try {
        const r = await api<Count>(P + "count");
        if (live && r.latest > Number(localStorage.getItem(key) || 0)) {
          localStorage.setItem(key, String(r.latest));
          setN(r.open);
        }
      } catch {
        /* нет связи: спросим в следующий раз */
      }
    };
    void ask();
    const timer = window.setInterval(() => void ask(), EVERY);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [pilot]);
  useEffect(() => {
    if (!n) return;
    const timer = window.setTimeout(() => setN(0), SHOW);
    return () => clearTimeout(timer);
  }, [n]);
  if (!n) return null;
  return createPortal(
    <button type="button" className="ach-toast tch-toast" role="status" onClick={() => { setN(0); openLog("tasks"); }}>
      {tt("tasks_n", n)}
    </button>,
    document.body,
  );
}
