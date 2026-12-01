"""FR-12 – FR-16, UC-04, UC-06. Финансируемые мероприятия, сбор средств, выплаты, отчётность."""
from app import payments
from conftest import ADMIN, ORGANIZER, USER

SPONSOR = "sponsor@ecospot.kg"
EXECUTOR = "executor@ecospot.kg"
SEED_FUNDED_EVENT = 3      # «Расчистка пруда»: цель 45 000, собрано 25 000
CONFIRMED_PROBLEM_ID = 2

ESTIMATE = [
    {"kind": "works", "title": "Вывоз мусора подрядчиком", "amount": "8000"},
    {"kind": "transport", "title": "Самосвал", "amount": "1500.50"},
    {"kind": "materials", "title": "Мешки и перчатки", "amount": "500"},
]


def make_funded(client, h, **extra):
    body = {"title": "Вывоз свалки", "description": "Вывоз крупногабаритного мусора подрядчиком",
            "problem_id": CONFIRMED_PROBLEM_ID, "type": "funded", "address": "ул. Токтогула, 120",
            "starts_at": "2030-06-01T10:00:00+06:00", "estimate": ESTIMATE, "fundraising_deadline": "2030-05-20", **extra}
    return client.post("/api/events", json=body, headers=h)


def pay(client, h, eid, amount, success=True):
    co = client.post(f"/api/events/{eid}/donations", json={"amount": amount}, headers=h).json()
    client.post(f"/api/payments/mock/{co['provider_ref']}/complete", json={"success": success}, headers=h)
    return co


def approved_event(client, auth):
    e = make_funded(client, auth(ORGANIZER)).json()
    client.post(f"/api/events/{e['id']}/approve", json={"approve": True}, headers=auth(ADMIN))
    return e


def funded_event(client, auth):
    e = approved_event(client, auth)
    pay(client, auth(SPONSOR), e["id"], "10000.50")
    return e


# ---------- Смета и согласование ----------

def test_финансируемое_мероприятие_уходит_на_согласование(client, auth):
    r = make_funded(client, auth(ORGANIZER))
    assert r.status_code == 201
    e = r.json()
    assert e["status"] == "awaiting_approval" and e["goal_amount"] == 10000.50
    # на согласовании мероприятие не видно публично
    assert client.get(f"/api/events/{e['id']}").status_code == 404


def test_смета_обязательна(client, auth):
    assert make_funded(client, auth(ORGANIZER), estimate=[]).status_code == 400


def test_администратор_утверждает_смету_и_открывает_сбор(client, auth):
    e = make_funded(client, auth(ORGANIZER)).json()
    assert client.post(f"/api/events/{e['id']}/approve", json={"approve": True}, headers=auth(ORGANIZER)).status_code == 403
    r = client.post(f"/api/events/{e['id']}/approve", json={"approve": True}, headers=auth(ADMIN)).json()
    assert r["status"] == "fundraising"
    fin = client.get(f"/api/events/{e['id']}/finance").json()
    assert fin["approved_total"] == fin["estimate_total"] == 10000.50
    assert {i["kind"] for i in fin["estimate"]} == {"works", "transport", "materials"}


def test_отклонение_сметы_возвращает_в_черновик(client, auth):
    e = make_funded(client, auth(ORGANIZER)).json()
    r = client.post(f"/api/events/{e['id']}/approve", json={"approve": False, "comment": "Завышен транспорт"}, headers=auth(ADMIN)).json()
    assert r["status"] == "draft" and r["review_comment"] == "Завышен транспорт"


# ---------- Сбор средств и платежи ----------

def test_карточка_сбора_средств(client):
    f = client.get(f"/api/events/{SEED_FUNDED_EVENT}/funding").json()
    assert (f["goal"], f["collected"], f["remaining"], f["percent"], f["sponsors_count"]) == (45000, 25000, 20000, 55, 2)
    assert f["deadline"] and f["status"] == "fundraising"
    # имя анонимного спонсора скрыто от посторонних
    assert None in [d["sponsor_name"] for d in f["donations"]]


def test_каталог_мероприятий_которым_нужно_финансирование(client):
    ids = [e["id"] for e in client.get("/api/funding/events").json()]
    assert ids == [SEED_FUNDED_EVENT]


def test_неподтверждённый_платёж_не_учитывается(client, auth):
    co = client.post(f"/api/events/{SEED_FUNDED_EVENT}/donations", json={"amount": "3000"}, headers=auth(USER))
    assert co.status_code == 201 and co.json()["checkout_url"].startswith("/pay/")
    assert client.get(f"/api/events/{SEED_FUNDED_EVENT}/funding").json()["collected"] == 25000


def test_подтверждённый_платёж_учитывается(client, auth):
    pay(client, auth(USER), SEED_FUNDED_EVENT, "3000")
    assert client.get(f"/api/events/{SEED_FUNDED_EVENT}/funding").json()["collected"] == 28000
    assert any(n["type"] == "donation_confirmed" for n in client.get("/api/notifications", headers=auth(USER)).json())


def test_отклонённый_платёж_не_учитывается(client, auth):
    pay(client, auth(USER), SEED_FUNDED_EVENT, "3000", success=False)
    assert client.get(f"/api/events/{SEED_FUNDED_EVENT}/funding").json()["collected"] == 25000
    statuses = [d["status"] for d in client.get("/api/donations/mine", headers=auth(USER)).json()]
    assert "declined" in statuses


def test_webhook_с_неверной_подписью_отклоняется(client, auth):
    co = client.post(f"/api/events/{SEED_FUNDED_EVENT}/donations", json={"amount": "1000"}, headers=auth(USER)).json()
    r = client.post("/api/payments/webhook", json={"provider_ref": co["provider_ref"], "status": "confirmed", "signature": "подделка"})
    assert r.status_code == 400
    ok = client.post("/api/payments/webhook", json={"provider_ref": co["provider_ref"], "status": "confirmed",
                                                    "signature": payments.sign(co["provider_ref"], "confirmed")})
    assert ok.status_code == 200
    # повторный webhook не засчитывает платёж дважды
    again = client.post("/api/payments/webhook", json={"provider_ref": co["provider_ref"], "status": "confirmed",
                                                       "signature": payments.sign(co["provider_ref"], "confirmed")})
    assert again.status_code == 400
    assert client.get(f"/api/events/{SEED_FUNDED_EVENT}/funding").json()["collected"] == 26000


def test_чужой_платёж_нельзя_оплатить(client, auth):
    co = client.post(f"/api/events/{SEED_FUNDED_EVENT}/donations", json={"amount": "1000"}, headers=auth(USER)).json()
    r = client.post(f"/api/payments/mock/{co['provider_ref']}/complete", json={"success": True}, headers=auth(SPONSOR))
    assert r.status_code == 404


def test_сумма_собрана_статус_меняется_на_финансирование_собрано(client, auth):
    pay(client, auth(SPONSOR), SEED_FUNDED_EVENT, "20000")
    e = client.get(f"/api/events/{SEED_FUNDED_EVENT}").json()
    assert e["status"] == "funded"
    notes = client.get("/api/notifications", headers=auth(ORGANIZER)).json()
    assert any(n["type"] == "event_funded" for n in notes)
    # после завершения сбора новые взносы не принимаются
    assert client.post(f"/api/events/{SEED_FUNDED_EVENT}/donations", json={"amount": "100"}, headers=auth(USER)).status_code == 400


def test_взнос_только_на_открытый_сбор(client, auth):
    e = make_funded(client, auth(ORGANIZER)).json()  # ещё на согласовании
    assert client.post(f"/api/events/{e['id']}/donations", json={"amount": "100"}, headers=auth(SPONSOR)).status_code == 400


# ---------- Исполнители и выплаты (FR-15) ----------

def executor_id(client, auth):
    return client.get("/api/users/executors", headers=auth(ORGANIZER)).json()[0]["id"]


def test_полный_цикл_выплаты_исполнителю(client, auth):
    e = funded_event(client, auth)
    h_org, h_ex = auth(ORGANIZER), auth(EXECUTOR)
    p = client.post(f"/api/events/{e['id']}/payouts", headers=h_org,
                    json={"executor_id": executor_id(client, auth), "amount": "8000", "work_description": "Вывоз 2 тонн мусора"})
    assert p.status_code == 201
    pid = p.json()["id"]
    assert p.json()["status"] == "awaiting_review"

    # до отчёта и проверки выплатить нельзя
    assert client.post(f"/api/payouts/{pid}/pay", headers=h_org).status_code == 400
    assert client.post(f"/api/payouts/{pid}/review", json={"approve": True}, headers=h_org).status_code == 400

    r = client.post(f"/api/payouts/{pid}/report", data={"report": "Вывезено 2,1 т, фото прилагаю"}, headers=h_ex)
    assert r.status_code == 200 and r.json()["report"]
    assert client.post(f"/api/payouts/{pid}/review", json={"approve": True, "comment": "Принято"}, headers=h_org).json()["status"] == "awaiting_payout"

    paid = client.post(f"/api/payouts/{pid}/pay", headers=h_org).json()
    assert paid["status"] == "paid" and paid["paid_at"]
    assert client.get("/api/payouts/mine", headers=h_ex).json()[0]["status"] == "paid"
    fin = client.get(f"/api/events/{e['id']}/finance").json()
    assert fin["payouts_paid"] == 8000 and fin["balance"] == 2000.50


def test_доработка_отчёта_исполнителя(client, auth):
    e = funded_event(client, auth)
    pid = client.post(f"/api/events/{e['id']}/payouts", headers=auth(ORGANIZER),
                      json={"executor_id": executor_id(client, auth), "amount": "1000", "work_description": "Покос травы"}).json()["id"]
    client.post(f"/api/payouts/{pid}/report", data={"report": "Готово"}, headers=auth(EXECUTOR))
    r = client.post(f"/api/payouts/{pid}/review", json={"approve": False, "comment": "Нет фото"}, headers=auth(ORGANIZER)).json()
    assert r["status"] == "awaiting_review" and r["review_comment"] == "Нет фото"


def test_нельзя_назначить_работы_дороже_собранного(client, auth):
    e = funded_event(client, auth)
    r = client.post(f"/api/events/{e['id']}/payouts", headers=auth(ORGANIZER),
                    json={"executor_id": executor_id(client, auth), "amount": "50000", "work_description": "Очень дорого"})
    assert r.status_code == 400


def test_исполнителем_может_быть_только_роль_исполнитель(client, auth):
    e = funded_event(client, auth)
    users = client.get("/api/admin/users", headers=auth(ADMIN)).json()
    citizen = next(u for u in users if u["email"] == USER)
    r = client.post(f"/api/events/{e['id']}/payouts", headers=auth(ORGANIZER),
                    json={"executor_id": citizen["id"], "amount": "100", "work_description": "Что-то сделать"})
    assert r.status_code == 400


def test_чужой_исполнитель_не_сдаёт_отчёт(client, auth):
    e = funded_event(client, auth)
    pid = client.post(f"/api/events/{e['id']}/payouts", headers=auth(ORGANIZER),
                      json={"executor_id": executor_id(client, auth), "amount": "100", "work_description": "Работы"}).json()["id"]
    assert client.post(f"/api/payouts/{pid}/report", data={"report": "Сделал"}, headers=auth(USER)).status_code == 403


# ---------- Расходы и отчётность (FR-16, UC-06) ----------

def test_расходы_в_пределах_остатка(client, auth):
    e = funded_event(client, auth)
    h = auth(ORGANIZER)
    r = client.post(f"/api/events/{e['id']}/expenses", data={"kind": "materials", "title": "Мешки", "amount": "500"}, headers=h)
    assert r.status_code == 201
    too_much = client.post(f"/api/events/{e['id']}/expenses", data={"kind": "other", "title": "Лишнее", "amount": "99999"}, headers=h)
    assert too_much.status_code == 400
    fin = client.get(f"/api/events/{e['id']}/finance").json()
    assert fin["expenses_total"] == 500 and fin["balance"] == 9500.50


def test_итоговый_отчёт_и_уведомление_спонсорам(client, auth):
    e = funded_event(client, auth)
    h = auth(ORGANIZER)
    eid = e["id"]
    client.post(f"/api/events/{eid}/expenses", data={"kind": "materials", "title": "Мешки", "amount": "500"}, headers=h)
    # отчёт — только после завершения
    assert client.post(f"/api/events/{eid}/finance/report", data={"comment": "рано"}, headers=h).status_code == 400
    client.post(f"/api/events/{eid}/status", json={"status": "in_progress"}, headers=h)
    client.post(f"/api/events/{eid}/status", json={"status": "awaiting_review", "result_report": "Свалка вывезена"}, headers=h)
    assert client.post(f"/api/events/{eid}/status", json={"status": "completed"}, headers=h).json()["status"] == "completed"
    assert client.get(f"/api/problems/{CONFIRMED_PROBLEM_ID}").json()["status"] == "resolved"

    fin = client.post(f"/api/events/{eid}/finance/report", data={"comment": "Остаток пойдёт на следующий субботник"}, headers=h).json()
    rep = fin["report"]
    assert rep["status"] == "submitted"
    assert (rep["total_income"], rep["total_expenses"], rep["balance"]) == (10000.50, 500, 9500.50)

    fin = client.post(f"/api/events/{eid}/finance/report/review", json={"approve": True}, headers=auth(ADMIN)).json()
    assert fin["report"]["status"] == "approved"
    assert any(n["type"] == "report_published" for n in client.get("/api/notifications", headers=auth(SPONSOR)).json())


def test_отмена_мероприятия_возвращает_взносы(client, auth):
    h = auth(ORGANIZER)
    client.post(f"/api/events/{SEED_FUNDED_EVENT}/status", json={"status": "cancelled"}, headers=h)
    f = client.get(f"/api/events/{SEED_FUNDED_EVENT}/funding").json()
    assert f["collected"] == 0 and f["status"] == "cancelled"
    statuses = {d["status"] for d in client.get("/api/donations/mine", headers=auth(SPONSOR)).json()}
    assert statuses == {"refunded"}


def test_волонтёрское_мероприятие_без_этапа_сбора_средств(client, auth):
    body = {"title": "Субботник", "description": "Без оплаты труда участников", "problem_id": CONFIRMED_PROBLEM_ID,
            "type": "volunteer", "address": "двор", "starts_at": "2030-05-01T10:00:00+06:00"}
    e = client.post("/api/events", json=body, headers=auth(ORGANIZER)).json()
    assert e["status"] == "planned" and e["goal_amount"] is None
    assert client.get(f"/api/events/{e['id']}/funding").status_code == 400


def test_срок_сбора_не_позже_дня_мероприятия(client, auth):
    r = client.post("/api/events", json={
        "title": "Расчистка пруда", "description": "Нужна техника для расчистки", "problem_id": 2, "type": "funded",
        "address": "парк", "starts_at": "2030-06-01T10:00:00+06:00", "estimate": ESTIMATE,
        "fundraising_deadline": "2030-07-01"}, headers=auth(ORGANIZER))
    assert r.status_code == 400


def test_истёкший_сбор_скрыт_из_каталога_и_его_можно_продлить(client, auth):
    from datetime import date, timedelta
    from app.db import SessionLocal
    from app.models import Event
    e = approved_event(client, auth)
    with SessionLocal() as db:  # срок сбора истёк вчера
        db.get(Event, e["id"]).fundraising_deadline = date.today() - timedelta(days=1)
        db.commit()
    assert client.get(f"/api/events/{e['id']}").json()["fundraising_expired"] is True
    assert e["id"] not in [x["id"] for x in client.get("/api/funding/events").json()]
    assert e["id"] in [x["id"] for x in client.get("/api/funding/events", params={"all": True}).json()]
    # организатор продлевает срок — сбор снова открыт
    body = {"title": e["title"], "description": e["description"], "problem_id": CONFIRMED_PROBLEM_ID, "type": "funded",
            "address": e["address"], "starts_at": e["starts_at"], "max_participants": e["max_participants"],
            "fundraising_deadline": "2030-05-25"}
    r = client.patch(f"/api/events/{e['id']}", json=body, headers=auth(ORGANIZER))
    assert r.status_code == 200 and r.json()["fundraising_expired"] is False
