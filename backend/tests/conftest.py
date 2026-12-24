import os
os.environ.setdefault("ALLOW_DEV_SECRET", "1")
# Never let the test suite write into the working database (backend/star_typing_web.db):
# test modules set DATABASE_URL too late when another test already imported app.config.
os.environ.setdefault("DATABASE_URL", "sqlite:///./test_suite.db")

import pytest  # noqa: E402


@pytest.fixture(autouse=True)
def _fresh_limits():
    """Счётчики попыток общие на процесс: один тест не должен запирать другой."""
    from app import limits
    limits.clear()
    yield
