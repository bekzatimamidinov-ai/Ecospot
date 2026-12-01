"""Кто может проводить мероприятия: субботник — любой житель, сбор средств — проверенный организатор."""
from conftest import ADMIN, ORGANIZER, USER
from test_07_funding import make_funded

REQUEST = {"phone": "+996 700 111 222", "about": "Провёл два субботника во дворе, хочу собрать на вывоз свалки"}


def review(client, auth, rid, approve, comment=""):
    return client.post(f"/api/admin/organizer-requests/{rid}/review",
                       json={"approve": approve, "comment": comment}, headers=auth(ADMIN))


def test_житель_не_может_открыть_сбор_средств(client, auth):
    r = make_funded(client, auth(USER))
    assert r.status_code == 403 and "заявку" in r.json()["detail"]


def test_заявка_одобрена_и_житель_открывает_сбор(client, auth):
    h = auth(USER)
    assert client.get("/api/organizer-requests/my", headers=h).json() is None
    r = client.post("/api/organizer-requests", json=REQUEST, headers=h)
    assert r.status_code == 201 and r.json()["status"] == "pending"
    # повторно, пока заявка рассматривается, подать нельзя
    assert client.post("/api/organizer-requests", json=REQUEST, headers=h).status_code == 400
    # администратор получил уведомление и видит заявку
    notes = client.get("/api/notifications", headers=auth(ADMIN)).json()
    assert any("организатора" in n["title"] for n in notes)
    pending = client.get("/api/admin/organizer-requests", params={"status": "pending"}, headers=auth(ADMIN)).json()
    rid = next(x["id"] for x in pending if x["user"]["name"] == "Бекзат Житель")

    r = review(client, auth, rid, True)
    assert r.status_code == 200 and r.json()["status"] == "approved"
    me = client.get("/api/auth/me", headers=h).json()
    assert me["role"] == "organizer"
    assert client.get("/api/organizer-requests/my", headers=h).json()["status"] == "approved"
    assert make_funded(client, h).status_code == 201
    # повторно рассмотреть нельзя
    assert review(client, auth, rid, False, "передумал").status_code == 400


def test_отказ_требует_причину_и_можно_подать_снова(client, auth):
    h = auth(USER)
    rid = client.post("/api/organizer-requests", json=REQUEST, headers=h).json()["id"]
    assert review(client, auth, rid, False).status_code == 400
    r = review(client, auth, rid, False, "Сначала проведите хотя бы один субботник")
    assert r.json()["status"] == "rejected"
    my = client.get("/api/organizer-requests/my", headers=h).json()
    assert my["status"] == "rejected" and "субботник" in my["comment"]
    assert client.get("/api/auth/me", headers=h).json()["role"] == "user"
    # после отказа можно подать новую заявку
    assert client.post("/api/organizer-requests", json=REQUEST, headers=h).status_code == 201


def test_заявку_подаёт_только_житель_и_рассматривает_админ(client, auth):
    assert client.post("/api/organizer-requests", json=REQUEST, headers=auth(ORGANIZER)).status_code == 400
    rid = client.post("/api/organizer-requests", json=REQUEST, headers=auth(USER)).json()["id"]
    assert client.get("/api/admin/organizer-requests", headers=auth(USER)).status_code == 403
    assert client.post(f"/api/admin/organizer-requests/{rid}/review", json={"approve": True},
                       headers=auth(ORGANIZER)).status_code == 403
