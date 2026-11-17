"""Сохранение загружаемых файлов в файловое хранилище (раздел 13 ТЗ)."""
import uuid

from fastapi import HTTPException, UploadFile

from .config import settings

IMAGE_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
DOCUMENT_TYPES = {**IMAGE_TYPES, "application/pdf": ".pdf"}
MAX_SIZE = 8 * 1024 * 1024


async def save_upload(f: UploadFile, allow_documents: bool = False) -> str:
    allowed = DOCUMENT_TYPES if allow_documents else IMAGE_TYPES
    ext = allowed.get(f.content_type or "")
    if not ext:
        raise HTTPException(400, f"Неподдерживаемый формат файла: {f.filename}")
    content = await f.read()
    if len(content) > MAX_SIZE:
        raise HTTPException(400, f"Файл {f.filename} больше 8 МБ")
    name = f"{uuid.uuid4().hex}{ext}"
    (settings.upload_dir / name).write_bytes(content)
    return f"/uploads/{name}"
