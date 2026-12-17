import { Disc3, Link2, Pencil, Plus, X } from "lucide-react";
import { useRef, useState } from "react";
import { categories, labels, type Action, type Detail, type Order, type Status } from "@/lib/connect/types";
import { External } from "./inbox-tools";
import s from "./inbox.module.css";

/** The client asked the studio to release the track: the draft is made on the partner's own label account. */
function StudioRelease({ order, contactId }: { order: Order; contactId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function open() {
    if (order.releaseId) return window.location.assign(`/dashboard/releases/${order.releaseId}/edit`);
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/partner/connect", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "studio_draft", contactId, orderId: order.id } satisfies Action)
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.releaseId !== "string") throw new Error(result?.error || "Не удалось создать релиз.");
      window.location.assign(`/dashboard/releases/${result.releaseId}/edit`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось создать релиз.");
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 rounded-2xl border border-[#ad99ff]/35 bg-[#ad99ff]/10 p-3">
      <p className="flex items-center gap-2 font-semibold"><Disc3 size={16} className="text-[#c3b4ff]" aria-hidden />Заявка на выпуск</p>
      <p className={s.meta}>Клиент просит выпустить «{order.title}» через вас. Уточните в чате имя артиста, обложку и дату, затем оформите релиз на своём аккаунте.</p>
      <button className={s.primary} disabled={busy} onClick={() => void open()}>
        {busy ? "Создаём…" : order.releaseId ? "Открыть релиз" : "Создать релиз"}
      </button>
      {error && <p role="alert" className={s.error}>{error}</p>}
    </div>
  );
}

export type Controls = { contactId: string; busy: boolean; error: string; run: (action: Action) => Promise<boolean> };

function OrderEditor({ order, contactId, busy, error, run }: Controls & { order?: Order }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = order ? "Изменить заказ" : "Создать заказ";
  return (
    <>
      <button className={order ? "" : s.primary} onClick={() => ref.current?.showModal()}>
        {order ? <Pencil size={14} /> : <Plus size={16} />}
        {title}
      </button>
      <dialog className={s.modal} ref={ref} aria-label={title}>
        <div className={s.row}>
          <h2 className="flex-1 text-lg">{title}</h2>
          <button aria-label="Закрыть" onClick={() => ref.current?.close()}>
            <X size={18} />
          </button>
        </div>
        <form
          className={s.stack}
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = new FormData(form);
            const value = (key: string) => String(data.get(key)).trim();
            if (
              await run({
                action: order ? "update" : "create",
                contactId,
                orderId: order?.id,
                title: value("title"),
                service: value("service"),
                description: value("description"),
                price: value("price") ? Number(value("price")) : null,
                currency: value("currency"),
                deadline: value("deadline") || null,
              })
            ) {
              if (!order) form.reset();
              ref.current?.close();
            }
          }}
        >
          <label>
            Название
            <input name="title" defaultValue={order?.title} maxLength={120} required />
          </label>
          <label>
            Услуга
            <input name="service" defaultValue={order?.service} maxLength={120} required />
          </label>
          <label>
            Задача
            <textarea name="description" defaultValue={order?.description} maxLength={3500} />
          </label>
          <label>
            Срок выполнения
            <input type="date" name="deadline" defaultValue={order?.deadline?.slice(0, 10)} />
          </label>
          <div className={s.row}>
            <label className="flex-1">
              Стоимость
              <input name="price" type="number" step="0.01" min="0" max="100000000" defaultValue={order?.price ?? ""} />
            </label>
            <label>
              Валюта
              <select name="currency" defaultValue={order?.currency}>
                {["RUB", "USD", "EUR"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </div>
          {error && (
            <p role="alert" className={s.error}>
              {error}
            </p>
          )}
          <button disabled={busy} className={s.primary}>
            Сохранить
          </button>
        </form>
      </dialog>
    </>
  );
}

export function MaterialEditor({ order, contactId, busy, error, run }: Controls & { order: Order }) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button onClick={() => ref.current?.showModal()}>
        <Link2 size={16} />
        Прикрепить ссылку
      </button>
      <dialog className={s.modal} ref={ref} aria-label="Прикрепить ссылку">
        <div className={s.row}>
          <h2 className="flex-1 text-lg">Материалы · {order.title}</h2>
          <button aria-label="Закрыть" onClick={() => ref.current?.close()}>
            <X size={18} />
          </button>
        </div>
        <form
          className={s.stack}
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = new FormData(form);
            const value = (key: string) => String(data.get(key)).trim();
            if (
              await run({
                contactId,
                action: "material",
                orderId: order.id,
                title: value("title"),
                category: value("category"),
                url: value("url"),
                comment: value("comment"),
              })
            ) {
              form.reset();
              ref.current?.close();
            }
          }}
        >
          <label>
            Название
            <input required maxLength={120} name="title" />
          </label>
          <label>
            Категория
            <select name="category">
              {categories.map((cat) => (
                <option key={cat}>{cat}</option>
              ))}
            </select>
          </label>
          <label>
            Ссылка на файл
            <input required name="url" type="url" pattern="https://.+" placeholder="https://" maxLength={1800} />
          </label>
          <label>
            Комментарий
            <textarea name="comment" maxLength={500} />
          </label>
          <p className={s.meta}>Проверьте доступ к файлу. Ссылка сохранится в заказе и уйдёт клиенту.</p>
          {error && (
            <p className={s.error} role="alert">
              {error}
            </p>
          )}
          <button disabled={busy} className={s.primary}>
            Отправить клиенту
          </button>
        </form>
      </dialog>
    </>
  );
}

export function OrderPanel({
  order,
  detail,
  connected,
  ...controls
}: Controls & { order?: Order; detail: Detail; connected: boolean }) {
  const { run, contactId, busy } = controls;
  const [materials, setMaterials] = useState(false);
  if (!order)
    return (
      <>
        <p className={s.meta}>Создайте заказ, чтобы прикреплять материалы и согласовывать результат.</p>
        <OrderEditor {...controls} />
      </>
    );
  const files = detail.materials.filter((m) => m.orderId === order.id);
  const closed = ["completed", "cancelled"].includes(order.status);
  const options = Object.keys(labels).filter((status) => {
    if (order.status === "approved") return status === "completed";
    if (order.status === "in_review") return status === "cancelled";
    return !["completed", "in_review", "approved", order.status].includes(status);
  });
  return (
    <>
      <label>
        Активный заказ
        <select
          value={order.id}
          disabled={busy}
          onChange={(e) => void run({ action: "select", contactId, orderId: e.target.value })}
        >
          {detail.orders.map((o) => (
            <option key={o.id} value={o.id}>
              {o.title}
            </option>
          ))}
        </select>
      </label>
      <div className={s.row}>
        <button onClick={() => setMaterials(false)} aria-pressed={!materials}>
          Заказ
        </button>
        <button onClick={() => setMaterials(true)} aria-pressed={materials}>
          Материалы · {files.length}
        </button>
      </div>
      {materials ? (
        <>
          {connected && !closed && <MaterialEditor {...controls} order={order} key={order.id} />}
          {!files.length && <p className={s.meta}>Ссылок пока нет</p>}
          {files.map((m) => (
            <div key={m.id} className={`${s.stack} ${s.material}`}>
              <div>
                <p className={s.meta}>
                  {m.category} · v{m.version}
                </p>
                <External url={m.url} showHost>{m.title}</External>
                <p>{m.comment}</p>
                <p className={s.meta}>
                  {m.author} · {new Date(m.createdAt).toLocaleDateString("ru-RU")}
                </p>
              </div>
              {order.approvedMaterialId === m.id ? (
                <p>Подтверждён клиентом</p>
              ) : (
                connected &&
                !closed &&
                order.status !== "approved" &&
                m.category === "Финальный мастер" && (
                  <button
                    className={s.primary}
                    disabled={busy}
                    onClick={() => void run({ action: "approve", contactId, orderId: order.id, materialId: m.id })}
                  >
                    Отправить результат на согласование
                  </button>
                )
              )}
            </div>
          ))}
        </>
      ) : (
        <>
          <div>
            <p className={s.meta}>Услуга</p>
            {order.service}
          </div>
          {order.description && <p className="whitespace-pre-wrap">{order.description}</p>}
          {order.price !== null && (
            <div>
              <p className={s.meta}>Стоимость</p>
              {order.price.toLocaleString("ru-RU")} {order.currency}
            </div>
          )}
          {order.deadline && (
            <div>
              <p className={s.meta}>Срок выполнения</p>
              {new Date(order.deadline).toLocaleDateString("ru-RU", { timeZone: "UTC" })}
            </div>
          )}
          <label>
            Статус
            <select
              value={order.status}
              disabled={busy || closed}
              onChange={(e) => {
                const status = e.target.value as Status;
                if (
                  ["completed", "cancelled"].includes(status) &&
                  !window.confirm("Закрыть заказ? Изменить статус после этого будет нельзя.")
                )
                  return;
                void run({ action: "status", orderId: order.id, status, contactId });
              }}
            >
              <option value={order.status}>{labels[order.status]}</option>
              {options.map((st) => (
                <option value={st} key={st}>
                  {labels[st as Status]}
                </option>
              ))}
            </select>
          </label>
          {order.studioRequested ? (
            <StudioRelease order={order} contactId={contactId} />
          ) : ["approved", "completed"].includes(order.status) && connected && (
            <div className="space-y-1.5">
              <button
                className={s.primary}
                disabled={busy}
                onClick={() => void run({ action: "release", contactId, orderId: order.id })}
              >
                Предложить выпуск релиза
              </button>
              <p className={s.meta}>Клиент получит кнопку «Выпустить через студию». Релиз вы оформите на своём аккаунте лейбла.</p>
            </div>
          )}
          {!closed && <OrderEditor {...controls} order={order} key={order.id} />}
        </>
      )}
      <OrderEditor {...controls} />
    </>
  );
}
