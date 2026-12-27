"use client";

import * as React from "react";
import { ArrowLeft, Loader2 } from "lucide-react";

import { FinanceOrphanAccrualsPanel } from "@/components/admin/finance-orphan-accruals-panel";
import { FinanceUnallocatedPanel } from "@/components/admin/finance-unallocated-panel";
import { CatalogImportView } from "@/components/admin/report-import/catalog-view";
import { FinanceReportView } from "@/components/admin/report-import/finance-view";
import { card, FileDrop, ImportList, primary, request, StatusBadge, when, type ImportItem, type ImportKind } from "@/components/admin/report-import/shared";
import { Tabs } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

const TABS: Record<ImportKind, string> = { finance: "Финансовые отчёты", catalog: "Каталог релизов" };
const API = "/api/admin/catalog-sync";

export function AdminCatalogSyncClient() {
  const [kind, setKind] = React.useState<ImportKind>("finance");
  const [lists, setLists] = React.useState<Record<ImportKind, ImportItem[]>>({ finance: [], catalog: [] });
  const [loading, setLoading] = React.useState(true);
  const [open, setOpen] = React.useState<{ kind: ImportKind; item: ImportItem } | null>(null);
  const [opening, setOpening] = React.useState<string | null>(null);
  const [file, setFile] = React.useState<File | null>(null);
  const [option, setOption] = React.useState(false);
  const [reading, setReading] = React.useState(false);
  const [busy, setBusy] = React.useState<"apply" | "rollback" | null>(null);
  const [confirming, setConfirming] = React.useState<string | null>(null);
  const [deleting, setDeleting] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const payload = await request<{ catalog?: ImportItem[]; finance?: ImportItem[] }>(`${API}/imports?limit=250`);
      setLists({ finance: payload.finance ?? [], catalog: payload.catalog ?? [] });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Не удалось загрузить список.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function run(work: () => Promise<void>) {
    setError(null);
    setDone(null);
    try {
      await work();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Не получилось. Попробуйте ещё раз.");
    }
  }

  const openItem = (id: string) =>
    run(async () => {
      setOpening(id);
      try {
        const payload = await request<{ item: ImportItem }>(`${API}/imports/${kind}/${id}`);
        setOpen({ kind, item: payload.item });
      } finally {
        setOpening(null);
      }
    });

  const read = () =>
    run(async () => {
      if (!file) return;
      setReading(true);
      try {
        const form = new FormData();
        form.set("file", file);
        form.set(kind === "catalog" ? "createMissing" : "commissionAlreadyDeducted", String(option));
        const payload = await request<{ preview: ImportItem }>(`${API}/${kind}/preview`, { method: "POST", body: form });
        setOpen({ kind, item: payload.preview });
        setFile(null);
        setOption(false);
        await load();
      } finally {
        setReading(false);
      }
    });

  const act = (action: "apply" | "rollback", body: Record<string, unknown> = {}) =>
    run(async () => {
      if (!open) return;
      setBusy(action);
      try {
        const payload = await request<{ item: ImportItem }>(`${API}/imports/${open.kind}/${open.item.id}/${action}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body)
        });
        setOpen({ kind: open.kind, item: payload.item });
        setDone(action === "rollback" ? "Отменено." : open.kind === "finance" ? "Готово, деньги начислены." : "Готово, каталог обновлён.");
        await load();
      } finally {
        setBusy(null);
      }
    });

  const confirmRow = (rowId: string) =>
    run(async () => {
      if (!open) return;
      setConfirming(rowId);
      try {
        const payload = await request<{ item: ImportItem }>(`${API}/imports/finance/${open.item.id}/confirm-row`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rowId })
        });
        setOpen({ kind: open.kind, item: payload.item });
      } finally {
        setConfirming(null);
      }
    });

  const remove = (item: ImportItem) => {
    const text = item.status === "CONFIRMED" && kind === "finance" ? `Удалить «${item.source_file_name}»? По нему уже начислены деньги: обычно сначала отменяют начисление.` : `Удалить «${item.source_file_name}» из списка?`;
    if (!window.confirm(text)) return;
    void run(async () => {
      setDeleting(item.id);
      try {
        await request(`${API}/imports/${kind}/${item.id}`, { method: "DELETE" });
        await load();
      } finally {
        setDeleting(null);
      }
    });
  };

  const message = error ? (
    <p role="alert" className="rounded-xl border border-rose-400/25 bg-rose-500/[0.08] px-4 py-3 text-[14px] text-rose-200">{error}</p>
  ) : done ? (
    <p role="status" className="rounded-xl border border-emerald-400/25 bg-emerald-500/[0.08] px-4 py-3 text-[14px] text-emerald-100">{done}</p>
  ) : null;

  if (open) {
    return (
      <div className="space-y-4 pb-10">
        <div>
          <button type="button" onClick={() => { setOpen(null); setError(null); setDone(null); }} className="inline-flex min-h-10 items-center gap-2 text-[14px] text-white/65 hover:text-white">
            <ArrowLeft className="h-4 w-4" /> Все файлы
          </button>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="min-w-0 break-words text-[20px] font-semibold text-white">{open.item.source_file_name}</h2>
            <StatusBadge kind={open.kind} status={open.item.status} />
          </div>
          <p className="mt-1 text-[13.5px] text-white/55">Загружен {when(open.item.created_at)}</p>
        </div>
        {message}
        {open.kind === "finance" ? (
          <FinanceReportView key={open.item.id} item={open.item} busy={busy} confirming={confirming} onConfirm={(rowId) => void confirmRow(rowId)} onApply={(params) => void act("apply", params)} onRollback={(params) => void act("rollback", params)} />
        ) : (
          <CatalogImportView key={open.item.id} item={open.item} busy={busy} onAction={(action) => void act(action)} />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-10">
      <Tabs
        tabs={Object.values(TABS)}
        active={TABS[kind]}
        onChange={(label) => {
          if (reading) return;
          setKind(label === TABS.catalog ? "catalog" : "finance");
          setFile(null);
          setOption(false);
          setError(null);
          setDone(null);
        }}
      />
      {message}
      <section className={cn(card, "p-5")}>
        <FileDrop title={kind === "finance" ? "Перетащите отчёт дистрибьютора" : "Перетащите файл с каталогом"} file={file} disabled={reading} onFile={setFile} />
        {file ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
            <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-[14px] text-white/80">
              <input type="checkbox" checked={option} disabled={reading} onChange={(event) => setOption(event.target.checked)} className="h-4 w-4 accent-[#7b61ff]" />
              {kind === "finance" ? "В файле суммы уже без нашей комиссии" : "Создать релизы, которых нет на сайте"}
            </label>
            <button type="button" disabled={reading} onClick={() => void read()} className={primary}>
              {reading ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {reading ? "Читаем файл…" : "Прочитать файл"}
            </button>
          </div>
        ) : null}
        <p className="mt-4 text-[14px] text-white/60">
          {kind === "finance" ? "Сначала покажем, что в файле и кому сколько выходит. Деньги начислятся только после вашего нажатия на последнем шаге." : "Сначала покажем, что изменится. Каталог обновится только после вашего нажатия."}
        </p>
      </section>
      <ImportList kind={kind} items={lists[kind]} loading={loading} opening={opening} deleting={deleting} onOpen={(id) => void openItem(id)} onDelete={remove} />
      {kind === "finance" ? (
        <>
          <FinanceUnallocatedPanel onApplied={() => void load()} />
          <FinanceOrphanAccrualsPanel />
        </>
      ) : null}
    </div>
  );
}
