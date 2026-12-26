"""SQLAlchemy engine / session (SQLite по умолчанию, Postgres через DATABASE_URL)."""

from __future__ import annotations

from collections.abc import Generator

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.config import settings


class Base(DeclarativeBase):
    pass


def _engine_url() -> str:
    return settings.database_url


def _is_sqlite() -> bool:
    return _engine_url().startswith("sqlite")


# timeout — sqlite3 busy wait (сек): фон-досев словаря не должен ронять register/login.
# NullPool: sqlite + QueuePool(5+10) в e2e/UI держит JSON-досев и съедает пул.
_connect_args = {"check_same_thread": False, "timeout": 30} if _is_sqlite() else {}
_engine_kwargs: dict = {"connect_args": _connect_args, "pool_pre_ping": True}
if _is_sqlite():
    _engine_kwargs["poolclass"] = NullPool
engine = create_engine(_engine_url(), **_engine_kwargs)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)

if _is_sqlite():

    @event.listens_for(engine, "connect")
    def _sqlite_on_connect(dbapi_conn, _connection_record) -> None:  # noqa: ANN001
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA journal_mode=WAL")
        cur.fetchall()
        cur.execute("PRAGMA busy_timeout=30000")
        cur.fetchall()
        cur.close()


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    from app import models  # noqa: F401
    from app import pilots as _pilots  # noqa: F401
    from app import sessions as _sessions  # noqa: F401
    from app import translate_cache as _tr  # noqa: F401
    from app import api_english as _en  # noqa: F401
    from app import api_language_learning as _lang_learn  # noqa: F401
    from app import api_speedread as _sr  # noqa: F401
    from app import api_missions as _mi  # noqa: F401
    from app import api_library as _lib  # noqa: F401
    from app import api_radio as _radio  # noqa: F401
    from app import api_lounge as _lounge  # noqa: F401
    from app import api_terraformer as _tf  # noqa: F401
    from app import api_import as _imp  # noqa: F401
    from app import api_integration as _integ  # noqa: F401 — «Путь» пилота
    from app import api_portal as _portal  # noqa: F401
    from app import api_docs as _docs  # noqa: F401
    from app import api_slides as _slides  # noqa: F401 — свои фото для слайдшоу
    from app import api_comm as _comm  # «Эфир»: комнаты и перенос прежней ленты
    from app import api_monkeytype as _mt  # noqa: F401
    from app import teacher_access as _teacher  # noqa: F401
    from app import teacher_cabinet as _cabinet  # noqa: F401 — письма-сводки учителю
    from app import course_progress as _course  # noqa: F401
    from app import api_orion as _orion  # noqa: F401 — orion_* таблицы нужны _ensure_columns
    from app import content_models as _content  # noqa: F401 — общая база контента
    from app import study_log as _journal  # журнал занятий: итоги дня, отчёты, достижения
    from app import api_achievements as _achievements  # noqa: F401 — счётчики достижений
    from app import github_rights as _github  # noqa: F401 — начатый вход через GitHub
    from app import api_course_partners as _course_partners  # noqa: F401 — партнёры «Курсов рядом»
    from app import accounts_models as _accounts  # noqa: F401 — аккаунты, успехи, рейтинг
    from app import book_cards as _book_cards  # noqa: F401 — карточки предложений из книг
    from app.lounge_sim import engine as _term_eng  # noqa: F401 — терминальные тренажёры
    from app import api_courses as _courses  # noqa: F401 — прогресс курсов «Отдыха»

    _journal.install()
    Base.metadata.create_all(bind=engine)
    _ensure_columns()
    _comm.prepare()


def _ensure_columns() -> None:
    """ALTER для уже существующих БД (create_all не добавляет колонки). SQLite + Postgres."""
    alters = [
        ("card_progress", "bin", "VARCHAR(32) DEFAULT 'inbox'"),
        ("card_progress", "english_xp", "INTEGER DEFAULT 0"),
        ("pilots", "avatar_data", "TEXT DEFAULT ''"),
        ("pilots", "is_guest", "BOOLEAN DEFAULT FALSE" if not _engine_url().startswith("sqlite") else "BOOLEAN DEFAULT 0"),
        ("pilots", "is_teacher", "BOOLEAN DEFAULT FALSE" if not _engine_url().startswith("sqlite") else "BOOLEAN DEFAULT 0"),
        ("pilots", "city", "VARCHAR(80) DEFAULT ''"),
        ("pilots", "in_rating", "BOOLEAN DEFAULT FALSE"),
        ("pilots", "auth_epoch", "INTEGER DEFAULT 0"),
        ("pilots", "github_login", "VARCHAR(64) DEFAULT ''"),
        ("pilots", "github_ok", "BOOLEAN DEFAULT FALSE"),
        ("pilots", "github_checked", "INTEGER DEFAULT 0"),
        ("accounts", "age_consent", "VARCHAR(16) DEFAULT ''"),
        ("teacher_groups", "join_code", "VARCHAR(16) DEFAULT ''"),
        ("pilots", "learning_language", "VARCHAR(16) DEFAULT ''"),
        ("pilots", "interface_language", "VARCHAR(16) DEFAULT 'uk'"),
        ("texts", "prepared", "TEXT DEFAULT ''"),
        ("texts", "prep_opts", "VARCHAR(256) DEFAULT ''"),
        ("texts", "is_public", "BOOLEAN DEFAULT FALSE" if not _engine_url().startswith("sqlite") else "BOOLEAN DEFAULT 0"),
        ("vocab_words", "slug", "VARCHAR(80) DEFAULT ''"),
        ("vocab_words", "rank", "INTEGER DEFAULT 0"),
        ("vocab_words", "meta", "TEXT DEFAULT ''"),
        ("card_progress", "known", "INTEGER DEFAULT 0"),
        ("card_progress", "my_tr", "VARCHAR(256) DEFAULT ''"),
        ("card_progress", "mark", "VARCHAR(16) DEFAULT ''"),
        ("card_progress", "returned_at", "BIGINT DEFAULT 0"),
        ("language_word_progress", "mark", "VARCHAR(16) DEFAULT ''"),
        ("language_word_progress", "returned_at", "BIGINT DEFAULT 0"),
        ("verb_marks", "returned_at", "BIGINT DEFAULT 0"),
        ("card_progress", "wh_state", "VARCHAR(16) DEFAULT ''"),
        ("card_progress", "wh_runs", "INTEGER DEFAULT 0"),
        ("card_progress", "wh_goal", "INTEGER DEFAULT 2"),
        ("card_progress", "wh_stars", "INTEGER DEFAULT 0"),
        ("orion_prefs", "active_agent", "VARCHAR(40) DEFAULT ''"),
        ("orion_prefs", "auto_switch", "BOOLEAN DEFAULT TRUE"),
        ("orion_agents", "fallback", "VARCHAR(40) DEFAULT ''"),
        ("orion_agents", "note", "VARCHAR(200) DEFAULT ''"),
        ("orion_agents", "voice", "VARCHAR(16) DEFAULT 'ship'"),
        ("card_progress", "wh_run", "TEXT DEFAULT ''"),
        ("card_progress", "wh_avg", "DOUBLE PRECISION DEFAULT 0" if not _engine_url().startswith("sqlite") else "FLOAT DEFAULT 0"),
        ("card_progress", "wh_q", "TEXT DEFAULT ''"),
        ("pilot_docs", "deleted_at", "TIMESTAMP"),
        ("pilot_docs", "kind", "VARCHAR(8) DEFAULT 'text'"),
        ("comm_messages", "images_json", "TEXT DEFAULT '[]'"),
        ("comm_messages", "room_id", "INTEGER DEFAULT 0"),
        ("comm_messages", "fold", "TEXT DEFAULT ''"),
        ("comm_messages", "reply_to", "INTEGER DEFAULT 0"),
        ("comm_messages", "client_id", "VARCHAR(40) DEFAULT ''"),
        ("comm_messages", "lang", "VARCHAR(8) DEFAULT ''"),
        ("comm_messages", "edited_at", "TIMESTAMP"),
        ("comm_messages", "deleted_at", "TIMESTAMP"),
        ("comm_messages", "hidden_at", "TIMESTAMP"),
        ("orion_messages", "kind", "VARCHAR(24) DEFAULT ''"),
        ("orion_messages", "clip_id", "VARCHAR(40) DEFAULT ''"),
        ("practice_tasks", "items", "TEXT DEFAULT '[]'"),
        ("practice_reps", "item_key", "VARCHAR(48) DEFAULT ''"),
        ("practice_reps", "checked", "INTEGER DEFAULT 0"),
        ("practice_reps", "misses", "INTEGER DEFAULT 0"),
        ("practice_reps", "streak", "INTEGER DEFAULT 0"),
        ("practice_tasks", "lang", "VARCHAR(8) DEFAULT 'en'"),
        ("practice_tasks", "group_id", "INTEGER DEFAULT 0"),
        ("practice_tasks", "batch", "VARCHAR(32) DEFAULT ''"),
        ("practice_tasks", "kind", "VARCHAR(12) DEFAULT 'homework'"),
        ("practice_tasks", "review", "VARCHAR(12) DEFAULT ''"),
        ("practice_tasks", "review_note", "VARCHAR(400) DEFAULT ''"),
        ("practice_task_events", "done_at", "TIMESTAMP"),
        ("practice_task_events", "day", "VARCHAR(10) DEFAULT ''"),
        ("teacher_group_members", "share_activity", "BOOLEAN DEFAULT FALSE"),
    ]
    url = _engine_url()
    with engine.begin() as conn:
        if url.startswith("sqlite"):
            for table, col, typedef in alters:
                rows = conn.execute(text(f"PRAGMA table_info({table})")).fetchall()
                if not rows:
                    continue          # таблицы ещё нет — create_all её создаст целиком
                names = {r[1] for r in rows}
                if col not in names:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {typedef}"))
            # Публичные книги каталога (аддитивно).
            try:
                conn.execute(
                    text(
                        "UPDATE texts SET is_public = 1 "
                        "WHERE IFNULL(is_public, 0) = 0 AND ("
                        "source LIKE 'gutenberg%' OR source LIKE 'bilingu%' "
                        "OR source LIKE 'bilingual%')"
                    )
                )
            except Exception:  # noqa: BLE001 — таблица texts ещё может отсутствовать
                pass
            _ensure_practice_rep_index(conn, sqlite=True)
            return

        # Postgres
        for table, col, typedef in alters:
            exists = conn.execute(
                text(
                    "SELECT 1 FROM information_schema.columns "
                    "WHERE table_name = :t AND column_name = :c"
                ),
                {"t": table, "c": col},
            ).fetchone()
            has_table = conn.execute(
                text(
                    "SELECT 1 FROM information_schema.tables "
                    "WHERE table_name = :t"
                ),
                {"t": table},
            ).fetchone()
            if not has_table:
                continue              # таблицы ещё нет — create_all её создаст целиком
            if not exists:
                conn.execute(text(f'ALTER TABLE "{table}" ADD COLUMN "{col}" {typedef}'))

        conn.execute(
            text(
                "UPDATE texts SET is_public = TRUE "
                "WHERE is_public IS NOT TRUE AND ("
                "source LIKE 'gutenberg%' OR source LIKE 'bilingu%' OR source LIKE 'bilingual%')"
            )
        )
        _ensure_practice_rep_index(conn, sqlite=False)


def _ensure_practice_rep_index(conn, *, sqlite: bool) -> None:
    """Повторения заданий ключуются по item_key: слово и предложения — разные слоты."""
    if sqlite:
        cols = {r[1] for r in conn.execute(text("PRAGMA table_info(practice_reps)")).fetchall()}
        if "item_key" not in cols:
            return
        names = [r[1] for r in conn.execute(text("PRAGMA index_list(practice_reps)")).fetchall()]
        # Старый UNIQUE(task,pilot,word) жил прямо в CREATE TABLE как autoindex —
        # его нельзя снять DROP INDEX, поэтому пересобираем маленькую таблицу.
        if any(str(name).startswith("sqlite_autoindex_practice_reps_") for name in names):
            new = ", ".join(c if c in cols else "0" for c in ("checked", "misses", "streak"))
            conn.execute(text("ALTER TABLE practice_reps RENAME TO practice_reps_old"))
            conn.execute(
                text(
                    "CREATE TABLE practice_reps ("
                    "id INTEGER PRIMARY KEY AUTOINCREMENT, "
                    "task_id INTEGER, pilot_id INTEGER, word_id INTEGER DEFAULT 0, "
                    "item_key VARCHAR(64) DEFAULT '', good INTEGER DEFAULT 0, "
                    "checked INTEGER DEFAULT 0, misses INTEGER DEFAULT 0, streak INTEGER DEFAULT 0, "
                    "attempts INTEGER DEFAULT 0, last_score INTEGER DEFAULT 0, "
                    "updated_at DATETIME)"
                )
            )
            conn.execute(
                text(
                    "INSERT INTO practice_reps "
                    "(id, task_id, pilot_id, word_id, item_key, good, checked, misses, streak, attempts, last_score, updated_at) "
                    "SELECT id, task_id, pilot_id, word_id, "
                    "COALESCE(NULLIF(item_key, ''), 'w:' || word_id), "
                    f"good, {new}, attempts, last_score, updated_at FROM practice_reps_old"
                )
            )
            conn.execute(text("DROP TABLE practice_reps_old"))
        else:
            conn.execute(
                text("UPDATE practice_reps SET item_key = 'w:' || word_id "
                     "WHERE item_key IS NULL OR item_key = ''")
            )
            if "uq_practice_rep" in names:
                conn.execute(text("DROP INDEX uq_practice_rep"))
        conn.execute(
            text("CREATE UNIQUE INDEX IF NOT EXISTS uq_practice_item_rep "
                 "ON practice_reps(task_id, pilot_id, item_key)")
        )
        conn.execute(
            text("CREATE INDEX IF NOT EXISTS ix_practice_reps_task_id ON practice_reps(task_id)")
        )
        conn.execute(
            text("CREATE INDEX IF NOT EXISTS ix_practice_reps_pilot_id ON practice_reps(pilot_id)")
        )
        conn.execute(
            text("CREATE INDEX IF NOT EXISTS ix_practice_reps_word_id ON practice_reps(word_id)")
        )
        return

    exists = conn.execute(
        text(
            "SELECT 1 FROM information_schema.columns "
            "WHERE table_name = 'practice_reps' AND column_name = 'item_key'"
        )
    ).fetchone()
    if not exists:
        return
    conn.execute(
        text("UPDATE practice_reps SET item_key = 'w:' || CAST(word_id AS TEXT) "
             "WHERE item_key IS NULL OR item_key = ''")
    )
    names = {
        r[0]
        for r in conn.execute(
            text("SELECT indexname FROM pg_indexes WHERE tablename = 'practice_reps'")
        ).fetchall()
    }
    if "uq_practice_rep" in names:
        conn.execute(text("DROP INDEX IF EXISTS uq_practice_rep"))
    conn.execute(text("ALTER TABLE practice_reps DROP CONSTRAINT IF EXISTS uq_practice_rep"))
    if "uq_practice_item_rep" not in names:
        conn.execute(
            text("CREATE UNIQUE INDEX uq_practice_item_rep "
                 "ON practice_reps(task_id, pilot_id, item_key)")
        )
