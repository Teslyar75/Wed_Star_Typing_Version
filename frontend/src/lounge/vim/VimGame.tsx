/** Отсек «VIM» в лобби: уроки из общей базы, прогресс на сервере + локальный кэш. */
import { useCallback, useEffect, useState } from "react";
import { t } from "../../i18n";
import GameShell from "../GameShell";
import VimTrainer, { type VimLesson } from "./VimTrainer";
import type { VimTopic } from "./VimReference";

const DONE_KEY = "st_vim_done";

type Props = {
  onLobby: () => void;
  onScore?: (score: number) => void;
};

function readLocal(): number[] {
  try {
    const raw = localStorage.getItem(DONE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((n) => typeof n === "number") : [];
  } catch {
    return [];
  }
}

function writeLocal(done: number[]): void {
  try {
    localStorage.setItem(DONE_KEY, JSON.stringify(done));
  } catch {
    /* приватный режим: прогресс останется только в памяти */
  }
}

export default function VimGame({ onLobby, onScore }: Props) {
  const [lessons, setLessons] = useState<VimLesson[] | null>(null);
  const [topics, setTopics] = useState<VimTopic[]>([]);
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState<number[]>(() => readLocal());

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
    // Справка F2 — отдельный запрос: без неё тренажёр всё равно работает.
    (async () => {
      try {
        const res = await fetch("/api/lounge/trainers/vim/references", { credentials: "include" });
        if (!res.ok) return;
        const body = (await res.json()) as { topics?: VimTopic[] };
        if (alive) setTopics(body.topics ?? []);
      } catch {
        /* справка не критична */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Серверный прогресс: уроки хранятся по id, в интерфейсе — по индексу.
  useEffect(() => {
    if (!lessons) return;
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/lounge/trainers/vim/progress", { credentials: "include" });
        if (!res.ok) return;
        const body = (await res.json()) as { done?: string[] };
        const ids = new Set(body.done ?? []);
        if (!ids.size || !alive) return;
        const fromServer = lessons
          .map((lesson, index) => (ids.has(lesson.id) ? index : -1))
          .filter((index) => index >= 0);
        setCompleted((prev) => {
          const merged = [...new Set([...prev, ...fromServer])].sort((a, b) => a - b);
          writeLocal(merged);
          return merged;
        });
      } catch {
        /* без сети работаем на локальном кэше */
      }
    })();
    return () => {
      alive = false;
    };
  }, [lessons]);

  const onComplete = useCallback(
    (lessonIndex: number) => {
      let added = false;
      setCompleted((prev) => {
        if (prev.includes(lessonIndex)) return prev;
        added = true;
        const next = [...prev, lessonIndex].sort((a, b) => a - b);
        writeLocal(next);
        return next;
      });
      if (!added) return;
      onScore?.(100);
      const lesson = lessons?.[lessonIndex];
      if (!lesson) return;
      void fetch(`/api/lounge/trainers/vim/lessons/${encodeURIComponent(lesson.id)}/done`, {
        method: "POST",
        credentials: "include",
      }).catch(() => {
        /* гость или офлайн: прогресс уже сохранён локально */
      });
    },
    [lessons, onScore],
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
      topics={topics}
      completed={completed}
      onComplete={onComplete}
      onLobby={onLobby}
    />
  );
}
