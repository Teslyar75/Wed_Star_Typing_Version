"""Контентные таблицы общей базы: слова, предложения, грамматика, уроки тренажёров.

Решение и схема — `docs/web/SHARED_DATABASE.md`. Читают все три клиента:
десктоп (через sync), веб (через BFF), мобильный (через BFF).
Пишет только сид из релиза десктопа.

Правила:
- учебный текст хранится русской фразой-ключом (`title_key`, тексты внутри `body_json`);
  переводы — в `content_strings`, как в stamina.i18n;
- вложенное (сетки, варианты, expect) — JSON, чтобы перенос из Python шёл один-в-один;
- у каждой строки есть `content_version`: клиент видит, когда контент обновился.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class ContentVersion(Base):
    """Версия контента: одна актуальная строка, старые — история."""

    __tablename__ = "content_versions"

    version: Mapped[str] = mapped_column(String(24), primary_key=True)  # YYYY.MM.N
    built_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    schema_version: Mapped[int] = mapped_column(Integer, default=1)
    source: Mapped[str] = mapped_column(String(64), default="desktop")
    licenses: Mapped[str] = mapped_column(Text, default="")
    active: Mapped[int] = mapped_column(Integer, default=1)


class ContentWord(Base):
    """Слово языка обучения. `slug` уникален внутри языка."""

    __tablename__ = "content_words"
    __table_args__ = (UniqueConstraint("lang", "slug", name="uq_content_word"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    content_version: Mapped[str] = mapped_column(String(24), index=True)
    lang: Mapped[str] = mapped_column(String(8), index=True)
    slug: Mapped[str] = mapped_column(String(80), index=True)
    lemma: Mapped[str] = mapped_column(String(120), default="")
    pos: Mapped[str] = mapped_column(String(24), default="")
    cefr: Mapped[str] = mapped_column(String(8), default="")
    rank: Mapped[int] = mapped_column(Integer, default=0, index=True)
    band: Mapped[str] = mapped_column(String(32), default="", index=True)
    gender: Mapped[str] = mapped_column(String(8), default="")
    morphology_json: Mapped[str] = mapped_column(Text, default="{}")
    translations_json: Mapped[str] = mapped_column(Text, default="{}")
    tags: Mapped[str] = mapped_column(String(255), default="")
    source: Mapped[str] = mapped_column(String(255), default="")


class ContentExample(Base):
    """Предложение с привязкой к словам: `word_slugs_json` — список slug."""

    __tablename__ = "content_examples"
    __table_args__ = (UniqueConstraint("lang", "external_id", name="uq_content_example"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    content_version: Mapped[str] = mapped_column(String(24), index=True)
    lang: Mapped[str] = mapped_column(String(8), index=True)
    external_id: Mapped[str] = mapped_column(String(48), default="")
    text: Mapped[str] = mapped_column(Text, default="")
    translation: Mapped[str] = mapped_column(Text, default="")
    source: Mapped[str] = mapped_column(String(255), default="")
    cefr: Mapped[str] = mapped_column(String(8), default="")
    word_slugs_json: Mapped[str] = mapped_column(Text, default="[]")


class ContentGrammarLesson(Base):
    """Урок грамматики: теория, примеры и упражнения лежат в `body_json`."""

    __tablename__ = "content_grammar_lessons"
    __table_args__ = (UniqueConstraint("lang", "lesson_id", name="uq_content_grammar_lesson"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    content_version: Mapped[str] = mapped_column(String(24), index=True)
    lang: Mapped[str] = mapped_column(String(8), index=True)
    lesson_id: Mapped[str] = mapped_column(String(80), index=True)
    level: Mapped[str] = mapped_column(String(8), default="", index=True)
    order_no: Mapped[int] = mapped_column(Integer, default=0)
    title_key: Mapped[str] = mapped_column(Text, default="")
    subtitle_key: Mapped[str] = mapped_column(Text, default="")
    body_json: Mapped[str] = mapped_column(Text, default="{}")


class ContentGrammarTable(Base):
    """Таблица урока грамматики (спряжение, склонение и т.п.)."""

    __tablename__ = "content_grammar_tables"
    __table_args__ = (UniqueConstraint("lang", "table_id", name="uq_content_grammar_table"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    content_version: Mapped[str] = mapped_column(String(24), index=True)
    lang: Mapped[str] = mapped_column(String(8), index=True)
    table_id: Mapped[str] = mapped_column(String(80), index=True)
    title_key: Mapped[str] = mapped_column(Text, default="")
    body_json: Mapped[str] = mapped_column(Text, default="{}")


class ContentLesson(Base):
    """Урок тренажёра (vim, docker, linux, powershell…): сетка, задания, expect."""

    __tablename__ = "content_lessons"
    __table_args__ = (UniqueConstraint("trainer", "lesson_id", name="uq_content_lesson"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    content_version: Mapped[str] = mapped_column(String(24), index=True)
    trainer: Mapped[str] = mapped_column(String(24), index=True)
    lesson_id: Mapped[str] = mapped_column(String(80), index=True)
    order_no: Mapped[int] = mapped_column(Integer, default=0)
    module_id: Mapped[str] = mapped_column(String(40), default="")
    title_key: Mapped[str] = mapped_column(Text, default="")
    keys: Mapped[str] = mapped_column(String(120), default="")
    body_json: Mapped[str] = mapped_column(Text, default="{}")


class ContentReference(Base):
    """Тема справки F2: теория и список команд/клавиш в `entries_json`."""

    __tablename__ = "content_references"
    __table_args__ = (UniqueConstraint("trainer", "topic_id", name="uq_content_reference"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    content_version: Mapped[str] = mapped_column(String(24), index=True)
    trainer: Mapped[str] = mapped_column(String(24), index=True)
    topic_id: Mapped[str] = mapped_column(String(80), index=True)
    order_no: Mapped[int] = mapped_column(Integer, default=0)
    title_key: Mapped[str] = mapped_column(Text, default="")
    blurb_key: Mapped[str] = mapped_column(Text, default="")
    theory_json: Mapped[str] = mapped_column(Text, default="[]")
    entries_json: Mapped[str] = mapped_column(Text, default="[]")


class ContentString(Base):
    """Перевод строки: ключ — русская фраза, как в stamina.i18n."""

    __tablename__ = "content_strings"
    __table_args__ = (UniqueConstraint("content_version", "string_key", "lang", name="uq_content_string"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    content_version: Mapped[str] = mapped_column(String(24), index=True)
    string_key: Mapped[str] = mapped_column(Text, index=True)
    lang: Mapped[str] = mapped_column(String(8), index=True)
    value: Mapped[str] = mapped_column(Text, default="")


class TrainerProgress(Base):
    """Прогресс тренажёра по пилоту: личный, пишется клиентом."""

    __tablename__ = "trainer_progress"
    __table_args__ = (UniqueConstraint("pilot_id", "trainer", "lesson_id", name="uq_trainer_progress"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    trainer: Mapped[str] = mapped_column(String(24), index=True)
    lesson_id: Mapped[str] = mapped_column(String(80), index=True)
    state_json: Mapped[str] = mapped_column(Text, default="{}")
    rev: Mapped[int] = mapped_column(Integer, default=1)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class SyncEvent(Base):
    """Очередь офлайн-обмена: применяется идемпотентно по `event_id`."""

    __tablename__ = "sync_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    event_id: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    kind: Mapped[str] = mapped_column(String(40), index=True)
    payload_json: Mapped[str] = mapped_column(Text, default="{}")
    created_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    applied_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

class ContentLanguage(Base):
    """Описатель языка: название, флаг, уровни, наборы. Заменяет импорт плагина."""

    __tablename__ = "content_languages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    content_version: Mapped[str] = mapped_column(String(24), index=True)
    code: Mapped[str] = mapped_column(String(8), unique=True, index=True)
    name_target: Mapped[str] = mapped_column(String(64), default="")
    name_native: Mapped[str] = mapped_column(String(64), default="")
    flag_emoji: Mapped[str] = mapped_column(String(16), default="")
    cefr_levels_json: Mapped[str] = mapped_column(Text, default="[]")
    freq_sets_json: Mapped[str] = mapped_column(Text, default="[]")
    thematic_sets_json: Mapped[str] = mapped_column(Text, default="{}")
    order_no: Mapped[int] = mapped_column(Integer, default=0)
