"""Движок терминальных тренажёров (Linux, PowerShell, Docker) с персистентностью в БД."""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, Session

from app.content_db_source import _DbContentSource
from app.db import Base
from app.lounge_sim import docker_reference, linux_reference, powershell_reference
from app.lounge_sim import terminal_missions as tm
from app.lounge_sim.docker_sim import DockerSimulator
from app.lounge_sim.linux_sim import HOME, LinuxSimulator
from app.lounge_sim.ps_sim import PowerShellSimulator
from app.lounge_sim.terminal_missions import MISSIONS_BY_KIND

VALID_KINDS = ("linux", "docker", "powershell")

REF_BY_KIND = {
    "linux": linux_reference,
    "docker": docker_reference,
    "powershell": powershell_reference,
}

TITLE_BY_KIND = {
    "linux": "Linux Terminal",
    "docker": "Docker CLI",
    "powershell": "PowerShell",
}


SIM_BY_KIND = {"linux": LinuxSimulator, "docker": DockerSimulator, "powershell": PowerShellSimulator}
Simulator = LinuxSimulator | DockerSimulator | PowerShellSimulator


class TrainerContentUnavailable(RuntimeError):
    def __init__(self, kind: str, section: str) -> None:
        self.kind = kind
        self.section = section
        super().__init__(f"{kind} trainer {section} are not seeded in the shared database")


def _missions_from_database(kind: str) -> list[dict[str, Any]]:
    lessons = _DbContentSource().trainer_lessons(kind)
    if not lessons:
        raise TrainerContentUnavailable(kind, "missions")

    # Тексты прошлых выпусков (без подсказок) описывают другие задания под теми же id:
    # пока базу не пересеяли, берём миссии, с которыми поставляется сам сервер.
    if any("tips" not in lesson for lesson in lessons):
        return list(MISSIONS_BY_KIND[kind])

    checks = {
        str(mission["id"]): mission["check"]
        for mission in MISSIONS_BY_KIND[kind]
    }
    missions = []
    for lesson in lessons:
        lesson_id = str(lesson.get("id") or "")
        check = checks.get(lesson_id)
        if check is None:
            raise RuntimeError(f"no completion check configured for {kind} mission {lesson_id!r}")
        missions.append({**lesson, "check": check})
    return missions


def _references_from_database(kind: str) -> list[dict[str, Any]]:
    topics = _DbContentSource().trainer_references(kind)
    if not topics:
        raise TrainerContentUnavailable(kind, "references")
    return topics


def _completions_from_topics(kind: str, topics: list[dict[str, Any]]) -> list[str]:
    result = []
    for topic in topics:
        for command in topic.get("commands", []):
            words = str(command.get("cmd", "")).split()
            head = " ".join(words[:2])
            if not head or head.startswith("-") or head in result:
                continue
            if kind == "docker" and not head.startswith("docker"):
                continue
            result.append(head)
    return result


class TerminalProgress(Base):
    """Прогресс и состояние симулятора пилота по каждому терминальному тренажёру."""

    __tablename__ = "terminal_progress"
    __table_args__ = (UniqueConstraint("owner_key", "kind", name="uq_term_owner_kind"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    owner_key: Mapped[str] = mapped_column(String(64), index=True)
    kind: Mapped[str] = mapped_column(String(24), index=True)
    completed_json: Mapped[str] = mapped_column(Text, default="[]")
    sim_state_json: Mapped[str] = mapped_column(Text, default="")
    score: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


def _owner_key(pilot_id: int | None) -> str:
    return f"pilot:{pilot_id}" if pilot_id is not None else "guest"


def _get_or_create_row(db: Session, pilot_id: int | None, kind: str) -> TerminalProgress:
    okey = _owner_key(pilot_id)
    row = (
        db.query(TerminalProgress)
        .filter(TerminalProgress.owner_key == okey, TerminalProgress.kind == kind)
        .first()
    )
    if row is None:
        row = TerminalProgress(owner_key=okey, kind=kind, completed_json="[]", sim_state_json="", score=0)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def _load(kind: str, state_json: str) -> tuple[Simulator, dict[str, Any]]:
    """Стенд и ход текущей миссии: {"mission", "log", "tips"}."""
    run: dict[str, Any] = {"mission": "", "log": [], "tips": 0}
    if state_json:
        try:
            data = json.loads(state_json)
            sim = SIM_BY_KIND[kind].from_dict(data)
            sim.calls = [str(c) for c in data.get("_calls") or []]
            return sim, {**run, **(data.get("_run") or {})}
        except Exception:  # noqa: BLE001 — состояние прошлой версии: начинаем с чистого стенда
            pass
    return SIM_BY_KIND[kind](), run


def _dump(sim: Simulator, run: dict[str, Any]) -> str:
    data = sim.to_dict()
    data["_calls"] = list(getattr(sim, "calls", []))[-80:]
    data["_run"] = {**run, "log": run["log"][-60:]}
    return json.dumps(data, ensure_ascii=False)


def _prompt_for(kind: str, sim: Simulator) -> tuple[str, str]:
    if kind == "docker":
        return "~", "docker@ship:~$"
    if kind == "powershell":
        return sim.cwd, f"PS {sim.cwd}>"
    short = "~" + sim.cwd[len(HOME):] if sim.cwd.startswith(HOME) else sim.cwd
    return sim.cwd, f"orion@ship:{short}$"


def _begin(mission: dict[str, Any], sim: Simulator, run: dict[str, Any]) -> None:
    """Начать миссию: подготовить стенд, забыть команды и подсказки предыдущей."""
    run.update(mission=mission["id"], log=[], tips=0)
    tm.prepare(mission, sim)


def _find(missions: list[dict[str, Any]], mission_id: str | None) -> dict[str, Any] | None:
    return next((m for m in missions if m["id"] == mission_id), None)


def _completed_list(row: TerminalProgress) -> list[str]:
    try:
        v = json.loads(row.completed_json or "[]")
        return [str(x) for x in v] if isinstance(v, list) else []
    except Exception:
        return []


def get_state(db: Session, pilot_id: int | None, kind: str) -> dict[str, Any]:
    missions = _missions_from_database(kind)
    topics = _references_from_database(kind)
    row = _get_or_create_row(db, pilot_id, kind)
    sim, _run = _load(kind, row.sim_state_json)
    done = set(_completed_list(row))
    cwd, prompt = _prompt_for(kind, sim)
    missions_out = [
        {
            "id": m["id"],
            "title": m["title"],
            "subtitle": m["subtitle"],
            "desc": m["desc"],
            "hint": m["hint"],
            "tips": len(m.get("tips") or []),
            "xp": int(m.get("xp", 30)),
            "done": m["id"] in done,
        }
        for m in missions
    ]
    out: dict[str, Any] = {
        "kind": kind,
        "title": TITLE_BY_KIND[kind],
        "cwd": cwd,
        "prompt": prompt,
        "missions": missions_out,
        "completed_ids": [m["id"] for m in missions_out if m["done"]],
        "score": int(row.score or 0),
        "completions": _completions_from_topics(kind, topics),
    }
    if kind == "docker" and isinstance(sim, DockerSimulator):
        out["containers_count"] = len(sim.containers)
        out["images_count"] = len(sim.images)
    return out


def get_reference(kind: str) -> dict[str, Any]:
    ref = REF_BY_KIND[kind]
    topics = _references_from_database(kind)
    topics_out = []
    for tp in topics:
        topics_out.append({
            "id": tp["id"],
            "title": tp["title"],
            "blurb": tp.get("blurb", ""),
            "theory": list(tp.get("theory", [])),
            "commands": [
                {
                    "cmd": c["cmd"],
                    "desc": c.get("desc", ""),
                    "example": c.get("example", c["cmd"]),
                    "sim": bool(c.get("sim", False)),
                }
                for c in tp.get("commands", [])
            ],
        })
    return {
        "kind": kind,
        "panel_title": getattr(ref, "PANEL_TITLE", TITLE_BY_KIND[kind]),
        "sim_hint": getattr(ref, "SIM_HINT", ""),
        "real_hint": getattr(ref, "REAL_HINT", ""),
        "total": sum(len(topic["commands"]) for topic in topics_out),
        "supported_count": sum(
            command["sim"]
            for topic in topics_out
            for command in topic["commands"]
        ),
        "topics": topics_out,
    }


def exec_command(
    db: Session,
    pilot_id: int | None,
    kind: str,
    cmd: str,
    mission_id: str | None = None,
) -> dict[str, Any]:
    missions = _missions_from_database(kind)
    row = _get_or_create_row(db, pilot_id, kind)
    sim, run = _load(kind, row.sim_state_json)
    done = _completed_list(row)

    # Без номера миссии — песочница: команды выполняются, но ничего не засчитывается
    target = _find(missions, mission_id)
    if target is not None and run["mission"] != target["id"]:
        _begin(target, sim, run)

    cmd_clean = (cmd or "").strip()
    output, exit_code = sim.execute(cmd_clean) if cmd_clean else ("", 0)
    solved, xp_gained, note, after = False, 0, "", ""
    if target is not None and cmd_clean:
        if exit_code == 0:
            run["log"].append(cmd_clean)
        solved = tm.solved(target, sim, output, run["log"])
        if solved:
            after = str(target.get("after") or "")
            if target["id"] not in done:
                done.append(target["id"])
                xp_gained = tm.reward(target, int(run["tips"]))
                row.completed_json = json.dumps(done, ensure_ascii=False)
                row.score = int(row.score or 0) + xp_gained
            run.update(mission="", log=[], tips=0)
        else:
            note = tm.progress_note(target, run["log"])

    row.sim_state_json = _dump(sim, run)
    db.commit()
    db.refresh(row)

    cwd, prompt = _prompt_for(kind, sim)
    res: dict[str, Any] = {
        "output": output,
        "exit_code": int(exit_code),
        "cwd": cwd,
        "prompt": prompt,
        "solved": solved,
        "solved_mission_id": target["id"] if solved and target else None,
        "after": after,
        "note": note,
        "xp_gained": xp_gained,
        "completed_ids": done,
        "score": int(row.score or 0),
    }
    if kind == "docker" and isinstance(sim, DockerSimulator):
        res["containers_count"] = len(sim.containers)
        res["images_count"] = len(sim.images)
    return res


def start_mission(db: Session, pilot_id: int | None, kind: str, mission_id: str) -> dict[str, Any]:
    """Открыть миссию: стенд для неё готов заранее, ещё до первой команды."""
    target = _find(_missions_from_database(kind), mission_id)
    if target is None:
        raise KeyError(mission_id)
    row = _get_or_create_row(db, pilot_id, kind)
    sim, run = _load(kind, row.sim_state_json)
    _begin(target, sim, run)
    row.sim_state_json = _dump(sim, run)
    db.commit()
    cwd, prompt = _prompt_for(kind, sim)
    return {"mission_id": target["id"], "cwd": cwd, "prompt": prompt}


def next_tip(db: Session, pilot_id: int | None, kind: str, mission_id: str) -> dict[str, Any]:
    """Подсказки по одной; после последней — решение. Снижают награду за миссию."""
    target = _find(_missions_from_database(kind), mission_id)
    if target is None:
        raise KeyError(mission_id)
    row = _get_or_create_row(db, pilot_id, kind)
    sim, run = _load(kind, row.sim_state_json)
    if run["mission"] != target["id"]:
        _begin(target, sim, run)
    tips = list(target.get("tips") or [])
    if int(run["tips"]) < len(tips):
        run["tips"] = int(run["tips"]) + 1
        out = {"n": run["tips"], "total": len(tips), "tip": tips[run["tips"] - 1], "solution": []}
    else:
        run["tips"] = tm.SOLUTION
        out = {"n": len(tips), "total": len(tips), "tip": "", "solution": list(target.get("expected") or [])}
    row.sim_state_json = _dump(sim, run)
    db.commit()
    return out


def reset_session(
    db: Session,
    pilot_id: int | None,
    kind: str,
    clear_progress: bool = False,
) -> dict[str, Any]:
    row = _get_or_create_row(db, pilot_id, kind)
    row.sim_state_json = ""
    if clear_progress:
        row.completed_json = "[]"
        row.score = 0
    db.commit()
    db.refresh(row)
    return get_state(db, pilot_id, kind)
