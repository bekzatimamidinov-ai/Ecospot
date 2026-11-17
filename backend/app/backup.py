"""Резервное копирование и восстановление базы данных (NFR-07).

    python -m app.backup create              создать дамп в backend/backups
    python -m app.backup list                список резервных копий
    python -m app.backup restore <файл>      восстановить базу из дампа

Хранятся последние 14 копий. Для ежедневного запуска добавьте команду
`python -m app.backup create` в Планировщик заданий Windows (или cron).
"""
import glob
import os
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from urllib.parse import urlparse

from .config import settings

KEEP = 14


def pg_tool(name: str) -> str:
    found = shutil.which(name)
    if found:
        return found
    candidates = sorted(glob.glob(rf"C:\Program Files\PostgreSQL\*\bin\{name}.exe"), reverse=True)
    if candidates:
        return candidates[0]
    sys.exit(f"Не найден {name}. Добавьте папку bin PostgreSQL в PATH.")


def conn_args() -> tuple[list[str], dict]:
    u = urlparse(settings.database_url.replace("+psycopg", ""))
    env = {**os.environ, "PGPASSWORD": u.password or ""}
    return ["-h", u.hostname or "localhost", "-p", str(u.port or 5432), "-U", u.username or "postgres", u.path.lstrip("/")], env


def create() -> Path:
    settings.backup_dir.mkdir(parents=True, exist_ok=True)
    out = settings.backup_dir / f"ecospot-{datetime.now():%Y%m%d-%H%M%S}.dump"
    args, env = conn_args()
    subprocess.run([pg_tool("pg_dump"), "-Fc", "-f", str(out), *args], env=env, check=True)
    for old in sorted(settings.backup_dir.glob("ecospot-*.dump"))[:-KEEP]:
        old.unlink()
    print(f"Резервная копия создана: {out}")
    return out


def restore(path: str) -> None:
    args, env = conn_args()
    subprocess.run([pg_tool("pg_restore"), "--clean", "--if-exists", "--no-owner", "-d", args[-1], *args[:-1], path],
                   env=env, check=True)
    print(f"База восстановлена из {path}")


def main() -> None:
    cmd = sys.argv[1] if len(sys.argv) > 1 else "create"
    if cmd == "create":
        create()
    elif cmd == "list":
        for f in sorted(settings.backup_dir.glob("ecospot-*.dump")):
            print(f"{f.name}  {f.stat().st_size // 1024} КБ")
    elif cmd == "restore" and len(sys.argv) > 2:
        restore(sys.argv[2])
    else:
        print(__doc__)


if __name__ == "__main__":
    main()
