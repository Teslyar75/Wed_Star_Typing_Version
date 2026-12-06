/** Отсек «VIM» в лобби: уроки из общей базы, прогресс в localStorage. */
import { useCallback, useEffect, useState } from "react";
import { t } from "../../i18n";
import GameShell from "../GameShell";
import VimTrainer, { type VimLesson } from "./VimTrainer";

const DONE_KEY = "st_vim_done";

type Props = {
  onLobby: () => void;
  onScore?: (score: number) => void;
};

function readDone(): number[] {
  try {
    const raw = localStorage.getItem(DONE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((n) => typeof n === "number") : [];
  } catch {
    return [];
  }
}

export default function VimGame({ onLobby, onScore }: Props) {
  const [lessons, setLessons] = useState<VimLesson[] | null>(null);
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState<number[]>(() => readDone().filter((n) => n >= 0));

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/lounge/trainers/vim/lessons", { credentials: "include" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as { lessons?: VimLesson[] };
        if (!alive) return;
        setLessons(body.lessons ?? []);
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const onComplete = useCallback(
    (lessonIndex: number) => {
      setCompleted((prev) => {
        if (prev.includes(lessonIndex)) return prev;
        const next = [...prev, lessonIndex];
        try {
          localStorage.setItem(DONE_KEY, JSON.stringify(next));
        } catch {
          /* приватный режим — прогресс только в памяти */
        }
        onScore?.(next.length * 100);
        return next;
      });
    },
    [onScore],
  );

  if (error) {
    return (
      <GameShell
        title={t("lounge_vim_title")}
        hint={`${t("vim_load_error")}: ${error}`}
        score={completed.length}
        record={completed.length}
        paused={false}
        over={false}
        onTogglePause={() => undefined}
        onRestart={() => undefined}
        onLobby={onLobby}
      >
        <div className="vim-empty muted">{t("vim_load_error")}</div>
      </GameShell>
    );
  }

  if (!lessons) {
    return (
      <GameShell
        title={t("lounge_vim_title")}
        hint={t("vim_loading")}
        score={0}
        record={0}
        paused={false}
        over={false}
        onTogglePause={() => undefined}
        onRestart={() => undefined}
        onLobby={onLobby}
      >
        <div className="vim-empty muted">{t("vim_loading")}</div>
      </GameShell>
    );
  }

  return (
    <VimTrainer
      lessons={lessons}
      completed={completed}
      onComplete={onComplete}
      onLobby={onLobby}
    />
  );
}
