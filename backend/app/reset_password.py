"""Новый пароль с самого сервера, когда почты нет: python -m app.reset_password <ник>

В Docker: docker compose exec backend python -m app.reset_password <ник>
"""
from __future__ import annotations

import secrets
import sys


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print(__doc__)
        return 2
    from app import accounts
    from app.db import SessionLocal, init_db

    init_db()
    with SessionLocal() as db:
        acc = accounts.find_account(db, argv[0])
        if acc is None:
            print(f"Аккаунта «{argv[0]}» нет.")
            return 1
        password = "-".join("".join(secrets.choice(accounts.CODE_CHARS) for _ in range(4)) for _ in range(3))
        accounts.set_password(db, acc, password, "reset_password_cli")
        print(f"Новый пароль для «{acc.nickname}»: {password}\nВойдите с ним и сразу смените.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
