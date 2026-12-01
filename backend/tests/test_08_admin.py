"""FR-21. Административная панель: районы, категории, блокировка, жалобы, журнал, финансы."""
from conftest import ADMIN, MOD_LENINSKY, ORGANIZER, USER


def test_управление_районами(client, auth):
    h = auth(ADMIN)
    r = client.post("/api/admin/districts", json={"name": "Алатоо", "center_lat": 42.80, "center_lng": 74.60}, headers=h)
    assert r.status_code == 201
    did = r.json()["id"]
    assert "Алатоо" in [d["name"] for d in client.get("/api/districts").json()]
    client.put(f"/api/admin/districts/{did}", json={"name": "Ала-Тоо", "center_lat": 42.80, "center_lng": 74.60}, headers=h)
    assert "Ала-Тоо" in [d["name"] for d in client.get("/api/districts").json()]
    assert client.delete(f"/api/admin/districts/{did}", headers=h).status_code == 204
    # район с проблемами удалить нельзя
    assert client.delete("/api/admin/districts/1", headers=h).status_code == 400


def test_управление_категориями(client, auth):
    h = auth(ADMIN)
    c = client.post("/api/admin/categories", json={"name": "Шум", "color": "#ff0000"}, headers=h).json()
    client.put(f"/api/admin/categories/{c['id']}", json={"name": "Шумовое загрязнение", "color": "#ff0000"}, headers=h)
    assert "Шумовое загрязнение" in [x["name"] for x in client.get("/api/categories").json()]
    assert client.delete(f"/api/admin/categories/{c['id']}", headers=h).status_code == 204
    assert client.delete("/api/admin/categories/1", headers=h).status_code == 400


def test_не_администратор_не_управляет_справочниками(client, auth):
    assert client.post("/api/admin/categories", json={"name": "Шум"}, headers=auth(MOD_LENINSKY)).status_code == 403


def test_блокировка_пользователя(client, auth):
    h = auth(ADMIN)
    uid = next(u["id"] for u in client.get("/api/admin/users", headers=h).json() if u["email"] == USER)
    token = auth(USER)
    client.put(f"/api/admin/users/{uid}/active", json={"is_active": False}, headers=h)
    assert client.post("/api/auth/login", json={"email": USER, "password": "ecospot123"}).status_code == 403
    assert client.get("/api/auth/me", headers=token).status_code == 401  # старый токен тоже не работает
    client.put(f"/api/admin/users/{uid}/active", json={"is_active": True}, headers=h)
    assert client.post("/api/auth/login", json={"email": USER, "password": "ecospot123"}).status_code == 200


def test_администратор_не_может_заблокировать_себя(client, auth):
    h = auth(ADMIN)
    me = client.get("/api/auth/me", headers=h).json()
    assert client.put(f"/api/admin/users/{me['id']}/active", json={"is_active": False}, headers=h).status_code == 400


def test_жалоба_на_комментарий_и_его_удаление(client, auth):
    c = client.post("/api/problems/1/comments", json={"text": "Оскорбительный текст"}, headers=auth(ORGANIZER)).json()
    r = client.post("/api/complaints", json={"target_type": "comment", "target_id": c["id"], "text": "Оскорбление в комментарии"},
                    headers=auth(USER))
    assert r.status_code == 201
    h = auth(ADMIN)
    open_ = client.get("/api/admin/complaints", params={"status": "open"}, headers=h).json()
    assert [x["id"] for x in open_] == [r.json()["id"]]
    res = client.post(f"/api/admin/complaints/{r.json()['id']}/resolve",
                      json={"status": "resolved", "resolution": "Комментарий удалён", "hide_target": True}, headers=h)
    assert res.json()["status"] == "resolved"
    assert c["id"] not in [x["id"] for x in client.get("/api/problems/1/comments").json()]
    assert any(n["type"] == "complaint_result" for n in client.get("/api/notifications", headers=auth(USER)).json())


def test_жалоба_на_несуществующий_объект(client, auth):
    r = client.post("/api/complaints", json={"target_type": "problem", "target_id": 9999, "text": "Неправда"}, headers=auth(USER))
    assert r.status_code == 404


def test_журнал_действий(client, auth, new_problem):
    p = new_problem()
    client.post(f"/api/problems/{p['id']}/moderate", json={"action": "confirm"}, headers=auth(MOD_LENINSKY))
    log = client.get("/api/admin/audit", headers=auth(ADMIN)).json()
    actions = [(x["action"], x["entity"], x["entity_id"]) for x in log]
    assert ("moderate:confirm", "problem", p["id"]) in actions
    assert ("create", "problem", p["id"]) in actions
    assert client.get("/api/admin/audit", headers=auth(USER)).status_code == 403


def test_финансовые_операции_для_администратора(client, auth):
    f = client.get("/api/admin/finance", headers=auth(ADMIN)).json()
    assert len(f["donations"]) == 2 and len(f["events"]) == 1
    assert client.get("/api/admin/finance", headers=auth(ORGANIZER)).status_code == 403


def test_возврат_взноса_администратором(client, auth):
    h = auth(ADMIN)
    did = client.get("/api/admin/finance", headers=h).json()["donations"][0]["id"]
    assert client.post(f"/api/admin/donations/{did}/refund", headers=h).json()["status"] == "refunded"
    assert client.post(f"/api/admin/donations/{did}/refund", headers=h).status_code == 400


def test_список_согласований(client, auth):
    body = {"title": "Вывоз", "description": "Вывоз мусора подрядчиком", "problem_id": 2, "type": "funded", "address": "x",
            "starts_at": "2030-06-01T10:00:00+06:00", "fundraising_deadline": "2030-05-01",
            "estimate": [{"kind": "works", "title": "Работы", "amount": "100"}]}
    e = client.post("/api/events", json=body, headers=auth(ORGANIZER)).json()
    a = client.get("/api/admin/approvals", headers=auth(ADMIN)).json()
    assert [x["id"] for x in a["events"]] == [e["id"]]


def test_отдельной_роли_спонсора_нет_взносы_делает_любой(client, auth):
    uid = client.get("/api/auth/me", headers=auth(USER)).json()["id"]
    r = client.put(f"/api/admin/users/{uid}/role", json={"role": "sponsor", "district_ids": []}, headers=auth(ADMIN))
    assert r.status_code == 400
    # демо-аккаунт, делавший взносы, — обычный пользователь
    assert client.get("/api/auth/me", headers=auth("sponsor@ecospot.kg")).json()["role"] == "user"
