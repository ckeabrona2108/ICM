import { TRANSFER_STATUS_LABEL, type CatalogTransferStatus } from "@/lib/catalog-transfer-shared";

/** Under a button that moves the request: the status it sets. The artist is told of each such move. */
export function StatusNote({ to }: { to: CatalogTransferStatus }) {
  return <p className="mt-2 text-[13.5px] text-white/55">Статус станет «{TRANSFER_STATUS_LABEL[to]}», артисту придёт сообщение.</p>;
}
