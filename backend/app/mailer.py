"""Письма: восстановление пароля и подтверждение почты. Настройки — только из окружения (SMTP_*).

Адрес отправителя и пароль ящика в репозиторий не попадают. Нет SMTP_HOST — писем нет,
и клиенты об этом знают заранее (`GET /api/v1/auth/info`).
"""
from __future__ import annotations

import logging
import re
import smtplib
import ssl
from email.message import EmailMessage

from app.config import settings

log = logging.getLogger("star.mail")
EMAIL_RE = re.compile(r"^[^@\s<>\"',;:\\()\[\]]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")

#: (тема, текст) — {name} ник, {code} код, {min} минут.
TEXTS = {
    "reset": {
        "ru": ("Star Typing: новый пароль", "Здравствуйте, {name}!\n\nКод для смены пароля: {code}\nОн действует {min} минут.\n\nЕсли вы не просили сменить пароль, ничего не делайте: без кода его не изменить."),
        "uk": ("Star Typing: новий пароль", "Вітаємо, {name}!\n\nКод для зміни пароля: {code}\nВін діє {min} хвилин.\n\nЯкщо ви не просили змінити пароль, нічого не робіть: без коду його не змінити."),
        "en": ("Star Typing: new password", "Hello {name},\n\nYour password reset code: {code}\nIt is valid for {min} minutes.\n\nIf you did not ask for a new password, ignore this message: it cannot be changed without the code."),
        "de": ("Star Typing: neues Passwort", "Hallo {name},\n\nder Code zum Ändern des Passworts: {code}\nEr gilt {min} Minuten.\n\nFalls Sie kein neues Passwort angefordert haben, tun Sie nichts: Ohne den Code lässt es sich nicht ändern."),
        "es": ("Star Typing: contraseña nueva", "Hola, {name}:\n\nCódigo para cambiar la contraseña: {code}\nEs válido durante {min} minutos.\n\nSi no lo has pedido, no hagas nada: sin el código no se puede cambiar."),
        "fr": ("Star Typing : nouveau mot de passe", "Bonjour {name},\n\nCode pour changer le mot de passe : {code}\nIl est valable {min} minutes.\n\nSi vous n'avez rien demandé, ne faites rien : sans le code, le mot de passe ne peut pas être changé."),
        "it": ("Star Typing: nuova password", "Ciao {name},\n\nCodice per cambiare la password: {code}\nVale {min} minuti.\n\nSe non l'hai chiesto tu, non fare nulla: senza il codice la password non si può cambiare."),
    },
    "email": {
        "ru": ("Star Typing: подтвердите почту", "Здравствуйте, {name}!\n\nКод подтверждения: {code}\nОн действует {min} минут.\n\nНа этот адрес придёт код, если вы забудете пароль."),
        "uk": ("Star Typing: підтвердьте пошту", "Вітаємо, {name}!\n\nКод підтвердження: {code}\nВін діє {min} хвилин.\n\nНа цю адресу надійде код, якщо ви забудете пароль."),
        "en": ("Star Typing: confirm your e-mail", "Hello {name},\n\nYour confirmation code: {code}\nIt is valid for {min} minutes.\n\nWe will use this address to send a code if you forget your password."),
        "de": ("Star Typing: E-Mail bestätigen", "Hallo {name},\n\nder Bestätigungscode: {code}\nEr gilt {min} Minuten.\n\nAn diese Adresse senden wir einen Code, falls Sie Ihr Passwort vergessen."),
        "es": ("Star Typing: confirma tu correo", "Hola, {name}:\n\nCódigo de confirmación: {code}\nEs válido durante {min} minutos.\n\nSi olvidas la contraseña, enviaremos un código a esta dirección."),
        "fr": ("Star Typing : confirmez votre e-mail", "Bonjour {name},\n\nCode de confirmation : {code}\nIl est valable {min} minutes.\n\nSi vous oubliez votre mot de passe, un code sera envoyé à cette adresse."),
        "it": ("Star Typing: conferma la tua e-mail", "Ciao {name},\n\nCodice di conferma: {code}\nVale {min} minuti.\n\nSe dimentichi la password, invieremo un codice a questo indirizzo."),
    },
}


def enabled() -> bool:
    return bool(settings.smtp_host and (settings.smtp_from or settings.smtp_user))


def valid_email(addr: str) -> bool:
    return len(addr) <= 254 and bool(EMAIL_RE.match(addr))


def send(to: str, subject: str, text: str) -> bool:
    """False — письмо не ушло; причина в журнале сервера, адрес получателя туда не пишем."""
    if not enabled():
        return False
    msg = EmailMessage()
    msg["From"] = settings.smtp_from or settings.smtp_user
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(text)
    ctx = ssl.create_default_context()
    try:
        if settings.smtp_ssl:
            box = smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=20, context=ctx)
        else:
            box = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=20)
        with box:
            if not settings.smtp_ssl:
                box.starttls(context=ctx)
            if settings.smtp_user:
                box.login(settings.smtp_user, settings.smtp_password)
            box.send_message(msg)
        return True
    except (OSError, smtplib.SMTPException) as exc:
        log.error("mail not sent: %s", type(exc).__name__)
        return False


def send_code(kind: str, to: str, lang: str, name: str, code: str, minutes: int) -> bool:
    subject, text = TEXTS[kind].get(lang) or TEXTS[kind]["en"]
    return send(to, subject, text.format(name=name, code=code, min=minutes))
