"""Star Typing Web API."""

from __future__ import annotations

import sys
from contextlib import asynccontextmanager

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware

from app.api_catalog import router as catalog_router
from app.api_english import router as english_router
from app.api_library import router as library_router
from app.api_migrate import router as migrate_router
from app.api_import import router as import_router
from app.api_integration import router as integration_router
from app.api_missions import router as missions_router
from app.api_orion import router as orion_router
from app.api_guide import router as guide_router
from app.api_updates import router as updates_router
from app.api_docs import router as docs_router
from app.api_comm import router as comm_router
from app.api_lab import router as lab_router
from app.api_pilots import router as pilots_router
from app.api_course_partners import router as course_partners_router
from app.api_accounts import router as accounts_router
from app.api_monkeytype import router as monkeytype_router
from app.api_portal import router as portal_router
from app.api_teacher import router as teacher_router
from app.teacher_cabinet import router as cabinet_router
from app.api_quotes import router as quotes_router
from app.api_languages import router as languages_router
from app.api_path import router as path_router
from app.api_drills import router as drills_router
from app.api_achievements import router as achievements_router
from app.api_language_learning import router as language_learning_router
from app.api_language_lists import router as language_lists_router
from app.api_typing_cards import router as typing_cards_router
from app.api_courses import router as courses_router
from app.api_lounge import router as lounge_router
from app.api_trainers import router as trainers_router
from app.api_trainer_progress import router as trainer_progress_router
from app.api_terraformer import router as terraformer_router
from app.api_radio import router as radio_router
from app.api_journal import router as journal_router
from app.api_slides import router as slides_router
from app.api_slideshow import router as slideshow_router
from app.api_reader import router as reader_router
from app.api_sessions import router as sessions_router
from app.api_speedread import router as speedread_router
from app.api_texts import router as texts_router
from app.api_trim import router as trim_router
from app.api_tts import router as tts_router
from app.config import check_secret, settings
from app.db import init_db

_repo = settings.repo_root()
if str(_repo) not in sys.path:
    sys.path.insert(0, str(_repo))


@asynccontextmanager
async def lifespan(_app: FastAPI):
    check_secret()
    init_db()
    from app.translate_jobs import ensure_worker

    ensure_worker()
    from app.api_english import start_seed_worker

    start_seed_worker()
    from app.teacher_cabinet import start_digests

    start_digests()
    import threading

    def _warm_english() -> None:
        try:
            from app import english_packs as packs
            packs.warmup()
        except Exception:
            pass

    threading.Thread(target=_warm_english, daemon=True, name="cefr-warmup").start()
    yield


app = FastAPI(title="Star Typing Web", version="0.9.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
        "http://localhost",
        "http://127.0.0.1",
        *(o.strip().rstrip("/") for o in settings.app_origins.split(",") if o.strip()),
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

from app import localize
from app.auth_deps import SecureCookies
from app.github_rights import router as github_router

app.middleware("http")(localize.middleware)  # переводы карточек — на языке интерфейса

app.add_middleware(SecureCookies)
app.include_router(trim_router)      # до /api/texts/{text_id}
app.include_router(texts_router)
app.include_router(library_router)
app.include_router(catalog_router)
app.include_router(sessions_router)
app.include_router(pilots_router)
app.include_router(course_partners_router)  # партнёры «Курсов рядом»
app.include_router(accounts_router)  # вход по нику, /me/summary, рейтинг
app.include_router(github_router)  # права разработчика через GitHub
app.include_router(quotes_router)
app.include_router(reader_router)
app.include_router(english_router)
app.include_router(speedread_router)
app.include_router(missions_router)
app.include_router(migrate_router)
app.include_router(import_router)
app.include_router(integration_router)  # вход с десктопа, «Путь», обмен прогрессом
app.include_router(radio_router)
app.include_router(slideshow_router)
app.include_router(journal_router)  # журнал занятий всех приложений
app.include_router(slides_router)  # свои фотографии пилота
app.include_router(lounge_router)
app.include_router(courses_router)
app.include_router(trainers_router)
app.include_router(trainer_progress_router)
app.include_router(terraformer_router)
app.include_router(tts_router)
app.include_router(orion_router)
app.include_router(guide_router)
app.include_router(updates_router)
app.include_router(docs_router)
app.include_router(comm_router)
app.include_router(lab_router)
app.include_router(portal_router)
app.include_router(monkeytype_router)   # панель MONKEYTYPE «Бортжурнала»: ник, ApeKey, ↻
app.include_router(teacher_router)
app.include_router(cabinet_router)
app.include_router(languages_router)
app.include_router(path_router)      # «Уроки»: путь A1–C2
app.include_router(achievements_router)
app.include_router(drills_router)    # «Тренажёры»: диктант, род и артикль
app.include_router(language_learning_router)
app.include_router(language_lists_router)
app.include_router(localize.router)
app.include_router(typing_cards_router)  # предложения из карточек для «Своего текста»


# «Мобильный модуль»: веб-сборка MyLingoStar Mobile (см. D:\MyLingoStar Mobile\build-mobile-module.ps1).
# Та же папка отдаётся Vite (:5174) и прод-сборкой/Caddy как /mobile-module/.
MOBILE_MODULE_DIR = Path(
    __import__("os").environ.get("MOBILE_MODULE_DIR")
    or Path(__file__).resolve().parents[2] / "frontend" / "public" / "mobile-module"
)


@app.get("/mobile-module", include_in_schema=False)
def mobile_module_redirect() -> RedirectResponse:
    return RedirectResponse(url="/mobile-module/")


if MOBILE_MODULE_DIR.is_dir():
    app.mount("/mobile-module", StaticFiles(directory=MOBILE_MODULE_DIR, html=True), name="mobile_module")


# Модули «Радиорубки», «Скорочтения» и «Курсов»: сборка — build-modules.sh репозитория My_Lab_Star_GO.
for _name in ("radio-module", "player-module", "reader-module", "courses-module"):
    _dir = Path(__file__).resolve().parents[2] / "frontend" / "public" / _name
    if _dir.is_dir():
        app.mount(f"/{_name}", StaticFiles(directory=_dir, html=True), name=_name)


@app.get("/api/health")
def health() -> dict[str, bool]:
    return {"ok": True}


@app.get("/api/meta")
def meta() -> dict[str, str]:
    try:
        from stamina import APP_NAME, __version__

        return {"app": APP_NAME, "desktop_version": __version__, "repo": str(_repo)}
    except ImportError:
        return {"app": "Star Typing Web", "desktop_version": "unknown", "repo": str(_repo)}
