"""Отправка электронной почты.

В режиме разработки письма не уходят наружу, а сохраняются в папку backend/outbox
в формате .eml (их можно открыть почтовым клиентом). Для реальной отправки
достаточно заменить функцию deliver() на SMTP.
"""
from datetime import datetime
from email.message import EmailMessage

from .config import settings

# Последние письма — для автотестов
sent_messages: list[EmailMessage] = []


def deliver(msg: EmailMessage) -> None:
    settings.outbox_dir.mkdir(parents=True, exist_ok=True)
    safe_to = msg["To"].replace("@", "_at_")
    name = f"{datetime.now():%Y%m%d-%H%M%S-%f}-{safe_to}.eml"
    (settings.outbox_dir / name).write_bytes(bytes(msg))


def send_email(to: str, subject: str, body: str) -> None:
    msg = EmailMessage()
    msg["From"] = settings.mail_from
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body)
    sent_messages.append(msg)
    del sent_messages[:-50]
    deliver(msg)
