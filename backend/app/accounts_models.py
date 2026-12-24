"""Закладные единой архитектуры: аккаунт как корень, пилот — его профиль.

Решение и обоснование — `docs/web/ACCOUNTS_AND_SYNC.md`.
Здесь только СХЕМА: таблицы и связи. Логики входа, миграции старых пилотов и
маршрутов пока нет — это закладные под работу следующих агентов.

Главное требование пилота
-------------------------
Человек входит **через интернет под своим ником** и сразу видит свой **рейтинг**
и **успехи**, чтобы продолжить работу с того места, где остановился, — с любого
из трёх клиентов (десктоп, веб, мобильный). Значит на сервере должны лежать не
только «сырые» таблицы прогресса, но и готовый ответ на вопрос «кто я и чего
достиг», который отдаётся одним запросом сразу после входа.

Две опоры этого:

1. **Счётчики успехов** (`pilot_summary`) — денормализованный снимок: XP, звание,
   место в рейтинге, серия дней, число достижений. Его пишет BFF при каждом
   изменении прогресса. Нужен, чтобы вход не собирал десяток таблиц.
2. **Каталог и получение достижений** (`content_achievements` + `pilot_achievements`)
   — что вообще бывает и что уже взято, с датой и значением счётчика.

Почему аккаунт над пилотом, а не вместо него
-------------------------------------------
Сегодня корень данных — `pilots`: вход по PIN, прогресс привязан к `pilot_id`.
Переписывать `pilot_id` в десятках таблиц прогресса — миграция с риском. Поэтому:

    accounts 1---n pilots 1---n <таблицы прогресса>

`pilots` остаётся владельцем прогресса, аккаунт добавляет вход и связь профилей.
У одного человека может быть несколько профилей (основной, детский, гостевой) —
рейтинг и достижения считаются по аккаунту, а не по отдельному профилю.

Чего здесь НЕТ (намеренно)
--------------------------
- Никакой миграции старых `pilots`: порядок описан в документе.
- Никакого кода входа и маршрутов: таблицы создаются `create_all` вместе с
  остальными и никому не мешают, пока аккаунтов нет.
- Никаких секретов в схеме: `password_hash` — bcrypt, `pin_hash` — как у пилотов,
  токены внешних провайдеров не храним вовсе (нужны только на время входа).
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, Index, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


# --------------------------------------------------------------------------- вход


class Account(Base):
    """Вход в систему по нику. Один человек — один аккаунт."""

    __tablename__ = "accounts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    # Ник для входа: латиница/цифры/точка/дефис/подчёркивание, сравнение без регистра.
    # Именно им пилот входит «под своим ником» с любого клиента.
    nickname: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    # Отображаемое имя, если отличается от ника («George Orwell» vs «orwell»).
    display_name: Mapped[str] = mapped_column(String(128), default="")
    # Почта — для восстановления доступа; может быть пустой (детский профиль, гость).
    email: Mapped[str] = mapped_column(String(255), default="", index=True)
    email_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    # Хэш пароля: bcrypt, как у пилотов. Пусто — вход только по PIN или OAuth.
    password_hash: Mapped[str] = mapped_column(String(128), default="")
    # PIN остаётся рабочим быстрым входом на своём устройстве (десктоп так и живёт).
    pin_hash: Mapped[str] = mapped_column(String(128), default="")
    # Права уровня системы, а не профиля.
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)
    is_teacher: Mapped[bool] = mapped_column(Boolean, default=False)
    is_guest: Mapped[bool] = mapped_column(Boolean, default=False)
    # Кто согласился на регистрацию: self (возраст позволяет) | parent (родитель) | "" (домашний сервер).
    age_consent: Mapped[str] = mapped_column(String(16), default="")
    accepted_terms_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # Мягкое удаление: аккаунт скрыт, данные целы, пока не истечёт срок.
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class AccountIdentity(Base):
    """Внешний вход: GitHub, Google и прочие. Одна строка — одна привязка."""

    __tablename__ = "account_identities"
    __table_args__ = (UniqueConstraint("provider", "subject", name="uq_account_identity"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    account_id: Mapped[int] = mapped_column(Integer, index=True)
    provider: Mapped[str] = mapped_column(String(32), index=True)   # github | google | ...
    subject: Mapped[str] = mapped_column(String(191), index=True)   # id у провайдера
    # Логин у провайдера — для показа «вход через GitHub: Teslyar75».
    display: Mapped[str] = mapped_column(String(191), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class AccountSession(Base):
    """Сессия входа: по одной на устройство/клиент, чтобы отзывать поштучно."""

    __tablename__ = "account_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    account_id: Mapped[int] = mapped_column(Integer, index=True)
    # `sid` кладётся в JWT: сервер отзывает сессию, не меняя SECRET_KEY и не
    # выкидывая человека с остальных устройств.
    sid: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    client: Mapped[str] = mapped_column(String(24), default="web")   # web | desktop | mobile
    device: Mapped[str] = mapped_column(String(120), default="")
    ip_hash: Mapped[str] = mapped_column(String(64), default="")     # хэш, не адрес
    user_agent: Mapped[str] = mapped_column(String(255), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class AccountPilot(Base):
    """Связь аккаунта с профилем. Профиль (`pilots`) остаётся владельцем прогресса."""

    __tablename__ = "account_pilots"
    __table_args__ = (
        UniqueConstraint("account_id", "pilot_id", name="uq_account_pilot"),
        Index("ix_account_pilots_primary", "account_id", "is_primary"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    account_id: Mapped[int] = mapped_column(Integer, index=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    # owner — основной профиль; child — детский/учебный; guest — временный.
    role: Mapped[str] = mapped_column(String(16), default="owner")
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class AccountLinkCode(Base):
    """Одноразовый код: привязать существующий профиль к аккаунту с другого клиента.

    Сценарий переустановки и переезда: на десктопе годами жил прогресс без
    аккаунта. Пилот входит в веб под ником, получает код, вводит его на десктопе —
    профиль привязывается, прогресс цел.
    """

    __tablename__ = "account_link_codes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    account_id: Mapped[int] = mapped_column(Integer, index=True)
    pilot_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    # link (привязать профиль) | login (войти) | device (новое устройство).
    purpose: Mapped[str] = mapped_column(String(16), default="link")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class AccountAudit(Base):
    """Журнал действий: вход, смена пароля, привязка, отзыв сессии."""

    __tablename__ = "account_audit"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    account_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    action: Mapped[str] = mapped_column(String(40), index=True)
    detail: Mapped[str] = mapped_column(Text, default="")
    client: Mapped[str] = mapped_column(String(24), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


# --------------------------------------------------------------------------- успехи


class AchievementCatalog(Base):
    """Каталог достижений: что вообще бывает. Содержимое, а не прогресс.

    Название и описание — русской фразой-ключом, переводы в `content_strings`:
    второй схемы переводов не заводим (см. SHARED_DATABASE.md §4.1).
    """

    __tablename__ = "content_achievements"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    achievement_id: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    title_key: Mapped[str] = mapped_column(Text, default="")
    desc_key: Mapped[str] = mapped_column(Text, default="")
    # icon — имя символа или файла; не URL, чтобы не тянуть ассеты в базу.
    icon: Mapped[str] = mapped_column(String(48), default="")
    category: Mapped[str] = mapped_column(String(24), default="general", index=True)
    # Как получить: {"kind":"xp","value":1500} | {"kind":"streak","value":30} | ...
    rule_json: Mapped[str] = mapped_column(Text, default="{}")
    order_no: Mapped[int] = mapped_column(Integer, default=0)
    hidden: Mapped[bool] = mapped_column(Boolean, default=False)


class PilotAchievement(Base):
    """Взятое достижение: у кого, когда, при каком значении счётчика."""

    __tablename__ = "pilot_achievements"
    __table_args__ = (
        UniqueConstraint("pilot_id", "achievement_id", name="uq_pilot_achievement"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    achievement_id: Mapped[str] = mapped_column(String(64), index=True)
    earned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # Значение счётчика в момент выдачи (XP, серия дней, число слов) — для истории.
    value: Mapped[int] = mapped_column(Integer, default=0)
    # Откуда узнали: client (клиент прислал) | server (сервер посчитал).
    source: Mapped[str] = mapped_column(String(16), default="server")


# --------------------------------------------------------------------------- рейтинг


class PilotSummary(Base):
    """Снимок «кто я и чего достиг» — то, что отдаётся сразу после входа по нику.

    Денормализация ради одного запроса: без неё вход собирал бы XP из `pilots`,
    статистику из `typing_sessions`, слова из `card_progress`, серию из логов.
    Источник правды — таблицы прогресса; эта строка их **кэш** и пересчитывается
    BFF при каждом изменении. Если кэш отстал, он пересобирается, а не «портится».
    """

    __tablename__ = "pilot_summary"

    pilot_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    account_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    xp: Mapped[int] = mapped_column(Integer, default=0)
    # Звание и его границы — как stamina/missions.RANKS: показываем «Адмирал флота»
    # и «до следующего 3000 XP». Дублируется, чтобы клиент не знал таблицу званий.
    rank_name: Mapped[str] = mapped_column(String(48), default="")
    rank_lo: Mapped[int] = mapped_column(Integer, default=0)
    rank_hi: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Рейтинг: очки для сортировки и место в общем списке. Место обновляет BFF
    # пакетно (не на каждый запрос), иначе лидерборд дёргает всю таблицу.
    rating_points: Mapped[int] = mapped_column(Integer, default=0, index=True)
    rating_place: Mapped[int | None] = mapped_column(Integer, nullable=True)
    best_cpm: Mapped[int] = mapped_column(Integer, default=0)
    last_cpm: Mapped[int] = mapped_column(Integer, default=0)
    streak_days: Mapped[int] = mapped_column(Integer, default=0)
    last_day: Mapped[str] = mapped_column(String(10), default="")      # YYYY-MM-DD
    words_known: Mapped[int] = mapped_column(Integer, default=0)
    achievements_done: Mapped[int] = mapped_column(Integer, default=0)
    achievements_total: Mapped[int] = mapped_column(Integer, default=0)
    # Где остановился: последний отсек/язык, чтобы клиент продолжил там же.
    last_zone: Mapped[str] = mapped_column(String(32), default="")
    last_lang: Mapped[str] = mapped_column(String(8), default="")
    updated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
