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
    assert len(lessons) == 55
    assert [item["order_no"] for item in lessons] == list(range(1, 56))
    assert len({item["lesson_id"] for item in lessons}) == 55
    first = lessons[0]
    assert first["lesson_id"] == "motion_basic"
    assert first["body"]["grid"], "сетка урока должна ехать в body"
    exam = lessons[-1]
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
    assert first["lessons"] == second["lessons"] == 55

    with engine.connect() as conn:
        count = conn.execute(text("SELECT COUNT(*) FROM content_lessons WHERE trainer='vim'")).scalar()
        refs = conn.execute(text("SELECT COUNT(*) FROM content_references WHERE trainer='vim'")).scalar()
    assert count == 55, "повторный сид не должен плодить дубли"
    assert refs == first["references"]
