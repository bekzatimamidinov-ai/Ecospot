# 🌿 EcoSpot

Веб-платформа для поиска и совместного решения местных экологических проблем Бишкека.
Курсовой проект по дисциплине «Процессы проектирования и разработки ПО» (КГТУ им. И. Раззакова, ПИ-2-24).

**Стек:** React + TypeScript + Vite · Leaflet / OpenStreetMap · Python FastAPI · SQLAlchemy · PostgreSQL · JWT

## Статус: реализованы все этапы ТЗ

| Раздел ТЗ | Статус |
|---|---|
| Архитектура и база данных (22 таблицы PostgreSQL) | ✅ |
| FR-01 Регистрация, вход (JWT, bcrypt), восстановление пароля по e-mail | ✅ |
| FR-02/03 Интерактивная карта, выбор района, автоопределение района | ✅ |
| FR-04 Создание проблемы с фото и координатами | ✅ |
| FR-05 Модерация: подтверждение, отклонение с причиной, дубликат, доп. проверка, поиск похожих | ✅ |
| FR-06 Статистика и модераторы по районам | ✅ |
| FR-07/08 Карточка проблемы, поддержка (1 раз на пользователя), комментарии | ✅ |
| FR-09 Уведомления: модераторам, подписчикам, автору, общие + копия на e-mail | ✅ |
| FR-10/11/17/18 Волонтёрские мероприятия: запись, лимит, участие, статусы, отчёт, фото «до/после» | ✅ |
| FR-12 Финансируемые мероприятия: смета, согласование администратором | ✅ |
| FR-13/14 Сбор средств, каталог для спонсоров, платёжный сервис (тестовый шлюз + webhook с HMAC) | ✅ |
| FR-15 Исполнители: согласование работ, отчёт, проверка, выплата | ✅ |
| FR-16 Расходы, финансовый отчёт, проверка и публикация, уведомление спонсорам | ✅ |
| FR-19 Поиск и фильтры | ✅ |
| FR-20 Личный кабинет: подписки, взносы, работы исполнителя, настройки, смена пароля | ✅ |
| FR-21 Админ-панель: пользователи и роли, блокировка, районы, категории, жалобы, журнал, финансы, согласования | ✅ |
| FR-22 Статистика по проблемам, районам, категориям, мероприятиям и финансам | ✅ |
| NFR-07 Резервное копирование и восстановление БД | ✅ |

**Платёжный сервис.** По ТЗ конкретный сервис выбирается отдельно, поэтому подключён тестовый шлюз
с протоколом как у реальных сервисов: создание платежа → страница оплаты сервиса → webhook с подписью HMAC-SHA256.
Данные карт в EcoSpot не попадают (NFR-05), неподтверждённые платежи не учитываются (FR-13).

**Почта.** В режиме разработки письма сохраняются в `backend/outbox/*.eml` вместо отправки по SMTP.

## Структура

```
EcoSpot/
├── backend/            FastAPI-приложение
│   ├── app/
│   │   ├── main.py         точка входа, CORS, статика /uploads
│   │   ├── models.py       ORM-модели (раздел 11 ТЗ)
│   │   ├── schemas.py      Pydantic-схемы
│   │   ├── security.py     JWT, хеширование паролей, роли
│   │   ├── notify.py       уведомления (+ копия на e-mail)
│   │   ├── mailer.py       отправка писем (dev: папка outbox)
│   │   ├── payments.py     платёжный сервис, подпись webhook
│   │   ├── finance.py      расчёт сбора, расходов, остатка
│   │   ├── uploads.py      сохранение фото и документов
│   │   ├── backup.py       резервное копирование БД
│   │   ├── seed.py         создание таблиц + демо-данные
│   │   └── routers/        auth, problems, events, funding, notifications, admin, common
│   ├── tests/              111 автотестов (pytest)
│   └── requirements.txt
│   └── requirements.txt
├── frontend/           React + TypeScript
│   └── src/ pages/, components/, api.ts, auth.tsx
├── db/schema.sql       DDL-схема PostgreSQL (pg_dump)
├── docs/               тестирование, отчёт тестов
└── .vscode/            задачи запуска для VS Code
```

## Запуск

Требуется: Python 3.11+, Node.js 18+, PostgreSQL 14+.

**1. База данных** (через psql под суперпользователем):

```sql
CREATE ROLE ecospot LOGIN PASSWORD 'ecospot';
CREATE DATABASE ecospot OWNER ecospot ENCODING 'UTF8' TEMPLATE template0;
```

**2. Backend**

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate          # Windows  (Linux/macOS: source .venv/bin/activate)
pip install -r requirements.txt
copy .env.example .env          # при необходимости поправьте DATABASE_URL (порт!)
python -m app.seed              # создаёт таблицы и демо-данные
uvicorn app.main:app --reload --port 8000
```

Swagger-документация API: http://127.0.0.1:8000/docs

**3. Frontend**

```bash
cd frontend
npm.cmd install
npm.cmd run dev
```

Открыть http://localhost:5173

В VS Code: `Terminal → Run Task → Запустить всё`.

> В PowerShell используйте `npm.cmd` вместо `npm`: по умолчанию Windows блокирует скрипт `npm.ps1`
> («выполнение сценариев отключено в этой системе»).

## Тестирование

111 автотестов API (pytest) на отдельной базе `ecospot_test`:

```bash
cd backend
pip install -r requirements-dev.txt
pytest
```

Тест-кейсы, покрытие требований и критериев приёмки: [docs/testing.md](docs/testing.md). HTML-отчёт: [docs/test-report.html](docs/test-report.html).

## Демо-аккаунты

Пароль у всех: `ecospot123`

| Роль | Почта |
|---|---|
| Администратор | admin@ecospot.kg |
| Модератор (Ленинский, Первомайский) | mod.leninsky@ecospot.kg |
| Модератор (Октябрьский, Свердловский) | mod.oktyabrsky@ecospot.kg |
| Организатор (может открывать сборы средств; субботник может провести любой житель) | organizer@ecospot.kg |
| Житель | user@ecospot.kg |
| Житель, поддерживающий мероприятия взносами | sponsor@ecospot.kg |
| Исполнитель | executor@ecospot.kg |

## Резервное копирование

```bash
cd backend
.venv\Scripts\python -m app.backup create            # дамп в backend/backups (хранятся 14 последних)
.venv\Scripts\python -m app.backup list
.venv\Scripts\python -m app.backup restore backups\<файл>.dump
```

Для ежедневного копирования добавьте `python -m app.backup create` в Планировщик заданий Windows.

## Статусы

- **Проблема:** pending → (extra_check) → confirmed / rejected / duplicate → planned → in_progress → resolved
- **Волонтёрское мероприятие:** planned → in_progress → completed (или cancelled).
- **Финансируемое мероприятие:** awaiting_approval → fundraising → funded → in_progress → awaiting_review → completed (или cancelled с возвратом взносов).
- **Платёж:** pending → confirmed / declined → refunded. **Выплата:** awaiting_review → awaiting_payout → initiated → paid / error.
- Статус мероприятия автоматически меняет статус связанной проблемы.

## Основные эндпоинты REST API

| Метод | Путь | Описание |
|---|---|---|
| POST | /api/auth/register, /api/auth/login | регистрация / вход |
| GET | /api/problems | список с поиском и фильтрами |
| POST | /api/problems | новая проблема (статус «Ожидает проверки») |
| POST | /api/problems/{id}/photos | загрузка фото |
| POST | /api/problems/{id}/support | поддержать / снять поддержку |
| GET | /api/problems/moderation/queue | очередь модератора по его районам |
| POST | /api/problems/{id}/moderate | решение модератора |
| GET/POST | /api/events | мероприятия |
| POST | /api/events/{id}/register, /cancel, /status | запись, отмена, смена статуса |
| GET/PUT | /api/subscriptions | подписки на районы и категории |
| GET | /api/notifications | уведомления |
| POST | /api/auth/forgot-password, /api/auth/reset-password | восстановление пароля |
| POST | /api/events/{id}/approve | утверждение сметы администратором |
| GET | /api/funding/events, /api/events/{id}/funding | каталог и карточка сбора средств |
| POST | /api/events/{id}/donations | создание платежа |
| POST | /api/payments/webhook | подтверждение от платёжного сервиса (HMAC) |
| POST | /api/events/{id}/expenses, /payouts | расходы, назначение исполнителя |
| POST | /api/payouts/{id}/report, /review, /pay | отчёт исполнителя, проверка, выплата |
| GET/POST | /api/events/{id}/finance, /finance/report | финансы и итоговый отчёт |
| POST | /api/complaints | жалоба |
| * | /api/admin/… | пользователи, районы, категории, жалобы, журнал, финансы |
| GET | /api/stats/districts, /api/stats/summary | статистика |
