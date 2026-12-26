"""Сид контента в общую базу: уроки VIM читаются из десктопа как данные."""

from __future__ import annotations

import pytest


def _desktop_root():
    from app.config import settings

    return settings.repo_root()


@pytest.mark.skipif(
    not (_desktop_root() / "stamina" / "lounge" / "vim_course_base.py").is_file(),
    reason="desktop vim data not available",
)
def test_vim_lessons_have_ids_and_order():
    from app.seed_content import build_vim_lessons

    lessons = build_vim_lessons()
    assert len(lessons) == 60
    assert [item["order_no"] for item in lessons] == list(range(1, 61))
    assert len({item["lesson_id"] for item in lessons}) == 60
    first = lessons[0]
    assert first["lesson_id"] == "motion_basic"
    assert first["body"]["grid"], "сетка урока должна ехать в body"
    exam = lessons[54]
    assert exam["lesson_id"] == "course_exam"


@pytest.mark.skipif(
    not (_desktop_root() / "stamina" / "lounge" / "vim_reference.py").is_file(),
    reason="desktop vim reference not available",
)
def test_vim_references_carry_theory_and_keys():
    from app.seed_content import build_vim_references

    refs = build_vim_references()
    assert len(refs) >= 10
    assert all(item["topic_id"] for item in refs)
    assert any(item["entries"] for item in refs)
    modes = next(item for item in refs if item["topic_id"] == "modes")
    assert len(modes["theory"]) == 3
    assert any("Esc" in (entry.get("cmd") or "") for entry in modes["entries"])


@pytest.mark.parametrize(
    ("trainer", "source_file"),
    [
        ("docker", "docker_trainer.py"),
        ("linux", "linux_trainer.py"),
        ("powershell", "powershell_trainer.py"),
    ],
)
def test_terminal_content_matches_desktop_sources(trainer, source_file):
    from app.config import settings
    from app.lounge_sim import terminal_missions as web_missions
    from app.lounge_sim import docker_reference, linux_reference, powershell_reference
    from app.seed_content import build_terminal_lessons, build_terminal_references

    if not (settings.repo_root() / "stamina" / "lounge" / source_file).is_file():
        pytest.skip("desktop terminal trainer data not available")

    lessons = build_terminal_lessons(trainer)
    expected_missions = web_missions.MISSIONS_BY_KIND[trainer]
    assert len(lessons) == len(expected_missions)
    for lesson, expected in zip(lessons, expected_missions):
        assert lesson["lesson_id"] == expected["id"]
        assert lesson["body"] == {key: value for key, value in expected.items() if key != "check"}

    reference_modules = {
        "docker": docker_reference,
        "linux": linux_reference,
        "powershell": powershell_reference,
    }
    refs = build_terminal_references(trainer)
    expected_topics = reference_modules[trainer].topics()
    assert len(refs) == len(expected_topics)
    for topic, expected in zip(refs, expected_topics):
        assert topic["topic_id"] == expected["id"]
        assert topic["title_key"] == expected["title"]
        assert topic["blurb_key"] == expected.get("blurb", "")
        assert topic["theory"] == expected.get("theory", [])
        assert topic["entries"] == expected.get("commands", [])


@pytest.mark.skipif(
    not (_desktop_root() / "stamina" / "lounge" / "vim_course_base.py").is_file(),
    reason="desktop vim data not available",
)
def test_seed_is_idempotent(tmp_path, monkeypatch):
    from sqlalchemy import create_engine, text
    from sqlalchemy.orm import sessionmaker

    import app.db as db_module

    db_path = tmp_path / "seed.db"
    engine = create_engine(f"sqlite:///{db_path.as_posix()}")
    monkeypatch.setattr(db_module, "engine", engine)
    monkeypatch.setattr(db_module, "SessionLocal", sessionmaker(bind=engine))

    import app.seed_content as seed

    monkeypatch.setattr(seed, "SessionLocal", sessionmaker(bind=engine))
    seed.init_db()
    first = seed.seed_trainer("vim", "2026.12.6")
    second = seed.seed_trainer("vim", "2026.12.6")
    assert first["lessons"] == second["lessons"] == 60

    with engine.connect() as conn:
        count = conn.execute(text("SELECT COUNT(*) FROM content_lessons WHERE trainer='vim'")).scalar()
        refs = conn.execute(text("SELECT COUNT(*) FROM content_references WHERE trainer='vim'")).scalar()
    assert count == 60, "повторный сид не должен плодить дубли"
    assert refs == first["references"]
