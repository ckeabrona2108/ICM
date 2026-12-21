import { Disc3, FileUp, Link2, Paperclip, Pencil, Plus, X } from "lucide-react";
import { useRef, useState } from "react";
import { categories, labels, type Action, type Detail, type Order, type Status } from "@/lib/connect/types";
import { External } from "./inbox-tools";
import s from "./inbox.module.css";

/** The client asked the studio to release the track: the draft is made on the partner's own label account. */
function StudioRelease({ order, contactId }: { order: Order; contactId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function open() {
    if (order.releaseId) return window.location.assign(`/dashboard/releases/${order.releaseId}/edit?quick=1`);
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/partner/connect", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "studio_draft", contactId, orderId: order.id } satisfies Action)
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.releaseId !== "string") throw new Error(result?.error || "Не удалось создать релиз.");
      window.location.assign(`/dashboard/releases/${result.releaseId}/edit?quick=1`);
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

export type Controls = {
  contactId: string; busy: boolean; error: string; run: (action: Action) => Promise<boolean>;
  /** Runs a task with the same busy state and reloads the chat after it. */
  perform: (task: () => Promise<unknown>) => Promise<boolean>;
};

const fileLimits = { telegram: 50, vk: 200 } as const;

/** Streams the file to the route with upload progress, so a 200 MB mix does not look frozen. */
function uploadFile(url: string, file: File, progress: (share: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (event) => event.lengthComputable && progress(event.loaded / event.total);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let message = "Не удалось отправить файл.";
      try { message = JSON.parse(xhr.responseText).error || message; } catch { /* keep the plain message */ }
      reject(new Error(message));
    };
    xhr.onerror = () => reject(new Error("Связь прервалась. Попробуйте ещё раз."));
    xhr.send(file);
  });
}

/**
 * «Отправить файл»: the studio's bot hands the file to the client in Telegram or VK. Inside an
 * order it is saved as the next version; a final master can ask the client to accept it.
 */
export function FileSender({ channel, clientName, order, contactId, busy, error, perform, compact = false }: Controls & {
  channel: "telegram" | "vk"; clientName: string; order?: Order; compact?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState<string>("Версии сведения");
  const [share, setShare] = useState<number | null>(null);
  const [local, setLocal] = useState("");
  const limit = fileLimits[channel];
  const open = order && !["completed", "cancelled", "approved"].includes(order.status);
  const canReview = open && category === "Финальный мастер" && order.status !== "in_review";
  const close = () => { ref.current?.close(); setFile(null); setShare(null); setLocal(""); };
  return (
    <>
      <button type="button" disabled={busy} aria-label="Отправить файл" title="Отправить файл" onClick={() => ref.current?.showModal()}>
        {compact ? <Paperclip size={17} /> : <><FileUp size={16} />Отправить файл</>}
      </button>
      <dialog className={s.modal} ref={ref} aria-label="Отправить файл" onClose={() => { setFile(null); setShare(null); setLocal(""); }}>
        <div className={s.row}>
          <h2 className="flex-1 text-lg">Отправить файл</h2>
          <button type="button" aria-label="Закрыть" onClick={close}><X size={18} /></button>
        </div>
        <p className={s.meta}>
          Бот студии отправит файл {clientName} в {channel === "vk" ? "VK" : "Telegram"}, до {limit} МБ.
          Файл останется в переписке клиента, а здесь сохранится запись об отправке. Финальный мастер в WAV или FLAC
          мы дополнительно храним закрыто: после утверждения клиент сразу выпустит трек без повторной загрузки.
        </p>
        <form
          className={s.stack}
          onSubmit={async (e) => {
            e.preventDefault();
            if (!file) return setLocal("Выберите файл.");
            if (file.size > limit * 1024 * 1024) {
              return setLocal(`Файл больше ${limit} МБ. Загрузите его в облако и прикрепите ссылку.`);
            }
            const data = new FormData(e.currentTarget);
            const value = (key: string) => String(data.get(key) ?? "").trim();
            const query = new URLSearchParams({ contactId, name: file.name });
            if (order) query.set("orderId", order.id);
            if (open) {
              query.set("title", value("title") || file.name.replace(/\.[^.]+$/u, ""));
              query.set("category", category);
              query.set("comment", value("comment"));
              if (canReview && data.get("review")) query.set("review", "1");
            }
            setLocal("");
            setShare(0);
            const sent = await perform(() => uploadFile("/api/partner/connect/document?" + query, file, setShare));
            if (sent) close();
            else setShare(null);
          }}
        >
          <label>
            Файл
            <input type="file" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          {open ? (
            <>
              <label>
                Название версии
                <input name="title" maxLength={120} placeholder={file ? file.name.replace(/\.[^.]+$/u, "") : "Например, Микс v2"} />
              </label>
              <label>
                Что это
                <select name="category" value={category} onChange={(e) => setCategory(e.target.value)}>
                  {categories.map((cat) => <option key={cat}>{cat}</option>)}
                </select>
              </label>
              <label>
                Комментарий для клиента
                <textarea name="comment" maxLength={500} placeholder="Например, подняли вокал и убрали шипящие" />
              </label>
              {canReview && (
                <label className="!flex items-start gap-2">
                  <input type="checkbox" name="review" defaultChecked className="!mt-1 !w-auto" />
                  <span>Попросить клиента подтвердить результат: придут кнопки «Подтвердить» и «Запросить изменения»</span>
                </label>
              )}
              <p className={s.meta}>Файл сохранится в заказе «{order.title}» как новая версия. Если клиенту что-то не понравится, он ответит в этот чат.</p>
            </>
          ) : (
            <p className={s.meta}>Файл уйдёт обычным сообщением. Чтобы вести версии и просить подтверждение, создайте заказ.</p>
          )}
          {share !== null && (
            <div className="space-y-1">
              <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full bg-violet-400 transition-[width]" style={{ width: `${Math.round(share * 100)}%` }} />
              </div>
              <p className={s.meta}>{share < 1 ? `Загружаем… ${Math.round(share * 100)}%` : "Бот передаёт файл клиенту…"}</p>
            </div>
          )}
          {(local || (share === null && error)) && <p role="alert" className={s.error}>{local || error}</p>}
          <button disabled={busy || !file} className={s.primary}>
            {busy ? "Отправляем…" : "Отправить клиенту"}
          </button>
        </form>
      </dialog>
    </>
  );
}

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
  channel,
  clientName,
  ...controls
}: Controls & { order?: Order; detail: Detail; connected: boolean; channel?: "telegram" | "vk"; clientName: string }) {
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
          {connected && !closed && (
            <div className={s.row}>
              {channel && <FileSender {...controls} channel={channel} clientName={clientName} order={order} key={"f" + order.id} />}
              <MaterialEditor {...controls} order={order} key={order.id} />
            </div>
          )}
          {!files.length && <p className={s.meta}>Файлов и ссылок пока нет</p>}
          {files.map((m) => (
            <div key={m.id} className={`${s.stack} ${s.material}`}>
              <div>
                <p className={s.meta}>
                  {m.category} · v{m.version}
                </p>
                {m.url.startsWith("file:")
                  ? <p className="flex items-center gap-1.5 font-medium"><Paperclip size={14} aria-hidden />{m.title}<span className={s.meta}>· файл отправлен в чат</span></p>
                  : <External url={m.url} showHost>{m.title}</External>}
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
                m.category === "Финальный мастер" && !m.url.startsWith("file:") && (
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
