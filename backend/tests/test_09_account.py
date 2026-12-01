"""FR-01 (восстановление пароля), FR-20, NFR-09, FR-22. Аккаунт, e-mail, статистика."""
import re

from app.mailer import sent_messages
from conftest import MOD_LENINSKY, USER


def last_mail_to(email: str):
    return next(m for m in reversed(sent_messages) if m["To"] == email)


def test_восстановление_пароля_по_почте(client):
    sent_messages.clear()
    r = client.post("/api/auth/forgot-password", json={"email": USER})
    assert r.status_code == 200
    body = last_mail_to(USER).get_content()
    token = re.search(r"token=([\w-]+)", body).group(1)
    r = client.post("/api/auth/reset-password", json={"token": token, "password": "newpass1"})
    assert r.status_code == 200 and r.json()["access_token"]
    assert client.post("/api/auth/login", json={"email": USER, "password": "newpass1"}).status_code == 200
    assert client.post("/api/auth/login", json={"email": USER, "password": "ecospot123"}).status_code == 401
    # ссылка одноразовая
    assert client.post("/api/auth/reset-password", json={"token": token, "password": "again12"}).status_code == 400


def test_восстановление_не_раскрывает_существование_почты(client):
    sent_messages.clear()
    a = client.post("/api/auth/forgot-password", json={"email": "nobody@mail.kg"})
    b = client.post("/api/auth/forgot-password", json={"email": USER})
    assert a.json() == b.json()
    assert [m["To"] for m in sent_messages] == [USER]


def test_неверный_токен_сброса(client):
    assert client.post("/api/auth/reset-password", json={"token": "abc", "password": "newpass1"}).status_code == 400


def test_смена_пароля(client, auth):
    h = auth(USER)
    assert client.post("/api/auth/change-password", json={"old_password": "wrong", "new_password": "newpass1"}, headers=h).status_code == 400
    assert client.post("/api/auth/change-password", json={"old_password": "ecospot123", "new_password": "newpass1"}, headers=h).status_code == 200
    assert client.post("/api/auth/login", json={"email": USER, "password": "newpass1"}).status_code == 200


def test_редактирование_профиля_и_отключение_писем(client, auth, new_problem):
    h = auth(MOD_LENINSKY)
    r = client.patch("/api/auth/me", json={"name": "Модератор Л.", "phone": "+996 700 000 000", "email_notifications": False}, headers=h)
    assert r.json()["name"] == "Модератор Л." and r.json()["email_notifications"] is False
    sent_messages.clear()
    new_problem()
    # внутреннее уведомление есть, а письма нет
    assert any(n["type"] == "moderation_needed" for n in client.get("/api/notifications", headers=h).json())
    assert all(m["To"] != MOD_LENINSKY for m in sent_messages)


def test_уведомления_дублируются_на_почту(client, new_problem):
    sent_messages.clear()
    new_problem()
    assert any(m["To"] == MOD_LENINSKY and "на проверку" in m["Subject"] for m in sent_messages)


def test_расширенная_статистика(client):
    s = client.get("/api/stats/summary").json()
    assert s["funds_raised"] == 25000 and s["donations_count"] == 2
    assert s["events_by_type"] == {"volunteer": 2, "funded": 1}
    assert s["moderation"]["confirmed"] >= 1
    assert sum(m["count"] for m in s["by_month"]) == 8
    for key in ("expenses_total", "payouts_total", "attended_total", "events_completed"):
        assert key in s
