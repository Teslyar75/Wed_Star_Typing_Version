/** Шаг большого проекта «Мастерской» (десктоп — stamina/lounge/project_game.py).
 *  Папку ученика сайт не видит: свой файл он вставляет для сверки, готовые скачивает архивом,
 *  а команды выполняет у себя и отмечает сам. */
import { useEffect, useState } from "react";
import { call, type Brief, type Item } from "./api";
import { ct } from "./courseI18n";
import Markdown from "./Markdown";

type Sample = { path: string; text: string; image: boolean };
type Reply = Brief & { ok: boolean; message: string; after: string; xp_gained: number };
type Props = { course: string; item: Item; done: boolean; onDone: (brief: Partial<Brief> & { xp_gained?: number }) => void };

export default function ProjectStep({ course, item, done, onDone }: Props) {
  const [files, setFiles] = useState<Sample[]>([]);
  const [no, setNo] = useState(0);
  const [mine, setMine] = useState("");
  const [note, setNote] = useState("");
  const [reply, setReply] = useState<Reply | null>(null);
  const isDo = item.kind === "do";

  useEffect(() => {
    let alive = true;
    setFiles([]);
    setNo(0);
    setMine("");
    setNote("");
    setReply(null);
    if (!isDo) {
      call<Sample[]>(`/${course}/files/${item.id}`).then((rows) => alive && setFiles(rows)).catch(() => alive && setNote(ct("net")));
    }
    return () => { alive = false; };
  }, [course, item.id, isDo]);

  const file = files[no];
  const shown = isDo ? item.run ?? "" : file ? (file.image ? ct("picture", file.path) : file.text) : "";
  const byHand = item.kind === "file" && !item.own;
  const send = async () => {
    setNote("");
    try {
      const res = await call<Reply>(`/${course}/step`, { item: item.id, code: byHand ? mine : "" });
      setReply(res);
      onDone(res);
    } catch {
      setNote(ct("net"));
    }
  };
  const copy = () => void navigator.clipboard?.writeText(shown).then(() => setNote(ct("copied"))).catch(() => undefined);
  const head = item.kind === "file" ? ct("step_file") : item.kind === "take" ? ct("step_take") : item.title;

  return (
    <section className="course-work" data-testid="project-step">
      <h3>{head}{files.length === 1 && <> · <code className="course-path">{files[0]!.path}</code></>}</h3>
      <Markdown text={item.prompt} />
      <div className="course-actions">
        <button type="button" className="hud-btn" onClick={copy} disabled={!shown || file?.image}>{ct("copy")}</button>
        {item.kind === "take" && <a className="hud-btn amber" href={`/api/lounge/courses/${course}/files/${item.id}/zip`} download>{ct("download")}</a>}
        {files.length > 1 && (
          <>
            <button type="button" className="hud-btn" aria-label="◀" onClick={() => setNo((n) => (n + files.length - 1) % files.length)}>◀</button>
            <button type="button" className="hud-btn" aria-label="▶" onClick={() => setNo((n) => (n + 1) % files.length)}>▶</button>
            <code>{no + 1}/{files.length} {file?.path}</code>
          </>
        )}
      </div>
      {item.kind === "take" && <p className="muted">{ct("unzip")}</p>}
      {shown && <pre className="course-sample">{shown}</pre>}
      {byHand && (
        <textarea className="course-editor" value={mine} rows={8} spellCheck={false} wrap="off" placeholder={ct("paste")}
          aria-label={ct("paste")} onChange={(e) => setMine(e.target.value)} />
      )}
      <div className="course-actions">
        <button type="button" className="hud-btn ok" disabled={byHand && !mine.trim()} onClick={() => void send()} data-testid="step-check">
          {byHand ? ct("compare") : done ? ct("step_done") : ct("i_did")}
        </button>
      </div>
      <div className="course-output" role="status">
        {note && <p className="note">{note}</p>}
        {reply?.ok && <p className="ok">{ct("step_done")}{reply.xp_gained ? ` +${reply.xp_gained} XP` : ""}</p>}
        {reply?.after && <p className="note">{reply.after}</p>}
        {reply && !reply.ok && <pre className="note">✗ {reply.message}</pre>}
      </div>
    </section>
  );
}
