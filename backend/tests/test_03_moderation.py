"""FR-05, FR-06, UC-02. Проверка достоверности сообщений модератором района."""
from conftest import ADMIN, MOD_LENINSKY, MOD_OKTYABRSKY, USER


def moderate(client, h, pid, action, **kw):
    return client.post(f"/api/problems/{pid}/moderate", json={"action": action, **kw}, headers=h)


def test_модератор_видит_очередь_только_своих_районов(client, auth, new_problem):
    p = new_problem()  # Ленинский
    q_len = [x["id"] for x in client.get("/api/problems/moderation/queue", headers=auth(MOD_LENINSKY)).json()]
    q_okt = [x["id"] for x in client.get("/api/problems/moderation/queue", headers=auth(MOD_OKTYABRSKY)).json()]
    assert p["id"] in q_len
    assert p["id"] not in q_okt


def test_администратор_видит_все_районы(client, auth, new_problem):
    p = new_problem()
    q = client.get("/api/problems/moderation/queue", headers=auth(ADMIN)).json()
    assert p["id"] in [x["id"] for x in q]
    assert len({x["district"]["id"] for x in q}) > 1


def test_обычный_пользователь_не_может_модерировать(client, auth, new_problem):
    p = new_problem()
    assert client.get("/api/problems/moderation/queue", headers=auth(USER)).status_code == 403
    assert moderate(client, auth(USER), p["id"], "confirm").status_code == 403


def test_модератор_чужого_района_не_может_проверить(client, auth, new_problem):
    p = new_problem()
    assert moderate(client, auth(MOD_OKTYABRSKY), p["id"], "confirm").status_code == 403


def test_подтверждение_проблемы(client, auth, new_problem):
    p = new_problem()
    r = moderate(client, auth(MOD_LENINSKY), p["id"], "confirm", comment="Проверено по фото")
    assert r.status_code == 200
    data = r.json()
    assert data["status"] == "confirmed"
    last = data["history"][-1]
    assert (last["old_status"], last["new_status"]) == ("pending", "confirmed")
    assert last["moderator"]["name"] == "Модератор Ленинского"


def test_отклонение_требует_причину(client, auth, new_problem):
    p = new_problem()
    assert moderate(client, auth(MOD_LENINSKY), p["id"], "reject").status_code == 400
    r = moderate(client, auth(MOD_LENINSKY), p["id"], "reject", comment="Мусор уже вывезен")
    assert r.json()["status"] == "rejected"


def test_отметка_дубликата(client, auth, new_problem):
    original = new_problem()
    dup = new_problem(title="Та же свалка")
    assert moderate(client, auth(MOD_LENINSKY), dup["id"], "duplicate").status_code == 400
    r = moderate(client, auth(MOD_LENINSKY), dup["id"], "duplicate", duplicate_of=original["id"])
    assert r.json()["status"] == "duplicate"
    assert f"№{original['id']}" in r.json()["history"][-1]["comment"]


def test_поиск_похожих_сообщений_рядом(client, auth, new_problem):
    a = new_problem()
    b = new_problem(title="Мусор рядом", lat=42.8592, lng=74.5562)
    similar = client.get(f"/api/problems/{b['id']}/similar", headers=auth(MOD_LENINSKY)).json()
    assert a["id"] in [x["id"] for x in similar]


def test_дополнительная_проверка_и_запрос_сведений(client, auth, new_problem):
    p = new_problem()
    r = moderate(client, auth(MOD_LENINSKY), p["id"], "request_info", comment="Пришлите фото ближе")
    assert r.json()["status"] == "needs_info"
    # после доп. проверки сообщение можно подтвердить
    assert moderate(client, auth(MOD_LENINSKY), p["id"], "confirm").json()["status"] == "confirmed"


def test_повторная_модерация_уже_проверенного_запрещена(client, auth, new_problem):
    p = new_problem()
    moderate(client, auth(MOD_LENINSKY), p["id"], "confirm")
    assert moderate(client, auth(MOD_LENINSKY), p["id"], "reject", comment="передумал").status_code == 400


def test_назначение_модератора_на_районы_администратором(client, auth):
    users = client.get("/api/admin/users", headers=auth(ADMIN)).json()
    citizen = next(u for u in users if u["email"] == USER)
    r = client.put(f"/api/admin/users/{citizen['id']}/role", json={"role": "moderator", "district_ids": [2, 4]}, headers=auth(ADMIN))
    assert r.status_code == 200
    assert sorted(r.json()["district_ids"]) == [2, 4]
    # не-админ назначать роли не может
    assert client.get("/api/admin/users", headers=auth(MOD_LENINSKY)).status_code == 403


def test_модератор_задаёт_приоритет_при_подтверждении(client, auth, new_problem):
    p = new_problem()
    r = moderate(client, auth(MOD_LENINSKY), p["id"], "confirm", priority=1)
    assert r.json()["status"] == "confirmed" and r.json()["priority"] == 1


def test_запрос_сведений_требует_пояснения(client, auth, new_problem):
    p = new_problem()
    assert moderate(client, auth(MOD_LENINSKY), p["id"], "request_info").status_code == 400


def test_автор_дополняет_сообщение_и_оно_возвращается_на_проверку(client, auth, new_problem):
    p = new_problem()
    moderate(client, auth(MOD_LENINSKY), p["id"], "request_info", comment="Пришлите фото ближе")
    mine = client.get("/api/problems", params={"mine": True}, headers=auth(USER)).json()
    item = next(x for x in mine if x["id"] == p["id"])
    assert item["status"] == "needs_info" and "Пришлите фото ближе" in item["moderator_comment"]

    body = {"title": "Свалка у дороги, уточнено", "description": "Добавлены подробности и ориентиры",
            "category_id": 1, "lat": 42.8590, "lng": 74.5560, "address": "у остановки"}
    r = client.put(f"/api/problems/{p['id']}", json=body, headers=auth(USER))
    assert r.status_code == 200
    assert r.json()["status"] == "pending" and r.json()["title"] == "Свалка у дороги, уточнено"
    # модератор получил уведомление
    notes = client.get("/api/notifications", headers=auth(MOD_LENINSKY)).json()
    assert any("дополнил" in n["title"] for n in notes)


def test_чужое_или_проверенное_сообщение_изменить_нельзя(client, auth, new_problem):
    p = new_problem()
    body = {"title": "Чужая правка", "description": "Пытаюсь изменить чужое", "category_id": 1, "lat": 42.859, "lng": 74.556}
    assert client.put(f"/api/problems/{p['id']}", json=body, headers=auth(MOD_LENINSKY)).status_code == 403
    moderate(client, auth(MOD_LENINSKY), p["id"], "confirm")
    assert client.put(f"/api/problems/{p['id']}", json=body, headers=auth(USER)).status_code == 400


def test_без_фото_подтвердить_нельзя(client, auth, new_problem):
    p = new_problem(photo=False)
    r = moderate(client, auth(MOD_LENINSKY), p["id"], "confirm")
    assert r.status_code == 400 and "фото" in r.json()["detail"]
    # запросить фото у автора при этом можно
    assert moderate(client, auth(MOD_LENINSKY), p["id"], "request_info", comment="Пришлите фото").status_code == 200


def test_модератор_видит_статистику_автора(client, auth, new_problem):
    def stats(pid):
        q = client.get("/api/problems/moderation/queue", headers=auth(MOD_LENINSKY)).json()
        return next(x for x in q if x["id"] == pid)

    fresh = new_problem(title="Новое сообщение")
    before = stats(fresh["id"])["author_stats"]
    good = new_problem()
    bad = new_problem(title="Ложное сообщение")
    moderate(client, auth(MOD_LENINSKY), good["id"], "confirm")
    moderate(client, auth(MOD_LENINSKY), bad["id"], "reject", comment="Не подтвердилось")

    item = stats(fresh["id"])
    after = item["author_stats"]
    assert item["photos_count"] == 1 and item["author"]["name"]
    assert after["confirmed"] == before["confirmed"] + 1
    assert after["rejected"] == before["rejected"] + 1
    assert after["total"] == before["total"] + 2  # само проверяемое сообщение не считается

    detail = client.get(f"/api/problems/{fresh['id']}", headers=auth(MOD_LENINSKY)).json()
    assert detail["author_stats"] == after
    # обычным пользователям статистика не показывается
    assert client.get(f"/api/problems/{fresh['id']}", headers=auth(USER)).json()["author_stats"] is None
