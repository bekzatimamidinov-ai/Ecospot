import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { ErrorText } from "../components/common";
import { money, PAYMENT_STATUS } from "../labels";

interface Info { provider_ref: string; amount: number; status: string; event_id: number; event_title: string }

/** Страница тестового платёжного сервиса. В реальной системе здесь будет форма оплаты сервиса. */
export default function PayPage() {
  const { ref } = useParams();
  const nav = useNavigate();
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { api<Info>(`/payments/mock/${ref}`).then(setInfo).catch((e) => setError(e.message)); }, [ref]);

  const complete = async (success: boolean) => {
    setBusy(true);
    try {
      await api(`/payments/mock/${ref}/complete`, { method: "POST", body: { success } });
      nav(`/events/${info!.event_id}`, { state: { notice: success
        ? `Спасибо! Платёж на ${money(info!.amount)} прошёл — взнос учтён в сборе.`
        : "Оплата отменена — деньги не списаны." } });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="container narrow">
      <div className="card paygate">
        <div className="paygate-head">🔒 Платёжный сервис <span className="chip">тестовый режим</span></div>
        {error && <ErrorText error={error} />}
        {info && (
          <>
            <p className="muted small">Получатель: EcoSpot · Назначение: «{info.event_title}»</p>
            <div className="big center">{money(info.amount)}</div>
            <p className="small muted center">Платёж № {info.provider_ref}</p>
            {info.status === "pending" ? (
              <>
                <p className="small">В тестовом режиме реальные деньги не списываются. Выберите результат оплаты:</p>
                <div className="row gap">
                  <button className="btn grow" disabled={busy} onClick={() => complete(true)}>Оплатить</button>
                  <button className="btn btn-outline grow" disabled={busy} onClick={() => complete(false)}>Отказаться</button>
                </div>
              </>
            ) : <p>Статус: <b>{PAYMENT_STATUS[info.status]}</b>. <Link to={`/events/${info.event_id}`}>Вернуться к мероприятию</Link></p>}
          </>
        )}
      </div>
    </div>
  );
}
