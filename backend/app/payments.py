"""Интеграция с платёжным сервисом (FR-13, FR-15, NFR-05).

Конкретный платёжный сервис по ТЗ выбирается отдельно, поэтому здесь реализован
тестовый шлюз с тем же протоколом, что у реальных сервисов:

1. сервер создаёт платёж и получает provider_ref + ссылку на страницу оплаты;
2. пользователь платит на стороне сервиса (данные карты в EcoSpot не попадают);
3. сервис присылает webhook с подписью HMAC-SHA256;
4. только после проверки подписи платёж считается подтверждённым.
"""
import hashlib
import hmac
import uuid

from .config import settings


def _secret() -> bytes:
    return settings.payment_webhook_secret.encode()


def new_reference(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:20]}"


def checkout_url(provider_ref: str) -> str:
    return f"/pay/{provider_ref}"


def sign(provider_ref: str, status: str) -> str:
    return hmac.new(_secret(), f"{provider_ref}:{status}".encode(), hashlib.sha256).hexdigest()


def verify(provider_ref: str, status: str, signature: str) -> bool:
    # сравнение байтов: строки с не-ASCII символами в compare_digest вызывают ошибку
    return hmac.compare_digest(sign(provider_ref, status).encode(), (signature or "").encode())


def transfer_to_executor(executor_is_active: bool) -> tuple[str, bool]:
    """Выплата исполнителю через сервис. Возвращает (provider_ref, успех)."""
    return new_reference("po"), executor_is_active
