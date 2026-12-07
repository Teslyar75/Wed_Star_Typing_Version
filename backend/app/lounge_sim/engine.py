"""Движок терминальных тренажёров (Linux, PowerShell, Docker) с персистентностью в БД."""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, Session

from app.db import Base
from app.lounge_sim import docker_reference, linux_reference, powershell_reference
from app.lounge_sim.docker_sim import DockerSimulator
from app.lounge_sim.missions import MISSIONS_BY_KIND
from app.lounge_sim.terminal_sim import FakeTerminalSimulator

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


def _load_sim(kind: str, state_json: str) -> FakeTerminalSimulator | DockerSimulator:
    if state_json:
        try:
            data = json.loads(state_json)
            if kind == "docker":
                return DockerSimulator.from_dict(data)
            sim = FakeTerminalSimulator.from_dict(data)
            calls = data.get("_calls")
            if isinstance(calls, list):
                sim.calls = [str(c) for c in calls[-80:]]
            return sim
        except Exception:
            pass
    return DockerSimulator() if kind == "docker" else FakeTerminalSimulator()


def _dump_sim(kind: str, sim: FakeTerminalSimulator | DockerSimulator) -> str:
    data = sim.to_dict()
    if kind != "docker" and isinstance(sim, FakeTerminalSimulator):
        data["_calls"] = list(sim.calls[-80:])
    return json.dumps(data, ensure_ascii=False)


def _prompt_for(kind: str, sim: FakeTerminalSimulator | DockerSimulator) -> tuple[str, str]:
    if kind == "docker":
        return "~", "docker@ship:~$"
    cwd = getattr(sim, "cwd", "/home/orion")
    if kind == "powershell":
        win_cwd = "C:\\ship" if cwd == "/home/orion" else ("C:" + cwd.replace("/", "\\"))
        return win_cwd, f"PS {win_cwd}>"
    short = "~" if cwd == "/home/orion" else cwd
    return cwd, f"orion@ship:{short}$"


def _completed_list(row: TerminalProgress) -> list[str]:
    try:
        v = json.loads(row.completed_json or "[]")
        return [str(x) for x in v] if isinstance(v, list) else []
    except Exception:
        return []


def get_state(db: Session, pilot_id: int | None, kind: str) -> dict[str, Any]:
    row = _get_or_create_row(db, pilot_id, kind)
    sim = _load_sim(kind, row.sim_state_json)
    done = set(_completed_list(row))
    cwd, prompt = _prompt_for(kind, sim)
    ref = REF_BY_KIND[kind]
    missions_out = [
        {
            "id": m["id"],
            "title": m["title"],
            "subtitle": m["subtitle"],
            "desc": m["desc"],
            "hint": m["hint"],
            "expected": list(m.get("expected", [])),
            "xp": int(m.get("xp", 30)),
            "done": m["id"] in done,
        }
        for m in MISSIONS_BY_KIND[kind]
    ]
    out: dict[str, Any] = {
        "kind": kind,
        "title": TITLE_BY_KIND[kind],
        "cwd": cwd,
        "prompt": prompt,
        "missions": missions_out,
        "completed_ids": [m["id"] for m in missions_out if m["done"]],
        "score": int(row.score or 0),
        "completions": list(ref.completions()),
    }
    if kind == "docker" and isinstance(sim, DockerSimulator):
        out["containers_count"] = len(sim.containers)
        out["images_count"] = len(sim.images)
    return out


def get_reference(kind: str) -> dict[str, Any]:
    ref = REF_BY_KIND[kind]
    topics_out = []
    for tp in ref.topics():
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
        "total": int(ref.total()),
        "supported_count": len(ref.supported()),
        "topics": topics_out,
    }


def exec_command(
    db: Session,
    pilot_id: int | None,
    kind: str,
    cmd: str,
    mission_id: str | None = None,
) -> dict[str, Any]:
    row = _get_or_create_row(db, pilot_id, kind)
    sim = _load_sim(kind, row.sim_state_json)
    done = _completed_list(row)
    done_set = set(done)

    cmd_clean = (cmd or "").strip()
    if not cmd_clean:
        cwd, prompt = _prompt_for(kind, sim)
        return {
            "output": "",
            "exit_code": 0,
            "cwd": cwd,
            "prompt": prompt,
            "solved": False,
            "solved_mission_id": None,
            "xp_gained": 0,
            "completed_ids": done,
            "score": int(row.score or 0),
        }

    output, exit_code = sim.execute(cmd_clean)

    # Проверяем выбранную миссию (или первую незавершённую, если mission_id не указан)
    missions = MISSIONS_BY_KIND[kind]
    target = None
    if mission_id:
        for m in missions:
            if m["id"] == mission_id:
                target = m
                break
    else:
        for m in missions:
            if m["id"] not in done_set:
                target = m
                break

    solved = False
    solved_id: str | None = None
    xp_gained = 0
    if target is not None:
        try:
            ok = bool(target["check"](sim, output))
        except Exception:
            ok = False
        if ok:
            solved = True
            solved_id = target["id"]
            if target["id"] not in done_set:
                done.append(target["id"])
                xp_gained = int(target.get("xp", 30))
                row.completed_json = json.dumps(done, ensure_ascii=False)
                row.score = int(row.score or 0) + xp_gained

    row.sim_state_json = _dump_sim(kind, sim)
    db.commit()
    db.refresh(row)

    cwd, prompt = _prompt_for(kind, sim)
    res: dict[str, Any] = {
        "output": output,
        "exit_code": int(exit_code),
        "cwd": cwd,
        "prompt": prompt,
        "solved": solved,
        "solved_mission_id": solved_id,
        "xp_gained": xp_gained,
        "completed_ids": done,
        "score": int(row.score or 0),
    }
    if kind == "docker" and isinstance(sim, DockerSimulator):
        res["containers_count"] = len(sim.containers)
        res["images_count"] = len(sim.images)
    return res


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
