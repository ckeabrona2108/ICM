import { TRANSFER_IMPRINT, isTransferArrived, isTransferPending, type CatalogTransferRelease, type CatalogTransferStatus } from "@/lib/catalog-transfer-shared";

/** A transfer as the admin sees it: five steps, one of them is the current one. */
export const TRANSFER_STEPS = ["check", "send", "arrive", "audio", "finish"] as const;
export type TransferStep = (typeof TRANSFER_STEPS)[number];
/** Whose move it is. */
export type TransferTurn = "admin" | "zvonko" | "artist" | "closed";

export interface TransferStepInput {
  status: CatalogTransferStatus;
  releases: Array<Pick<CatalogTransferRelease, "boundReleaseId" | "skipped" | "imprint">>;
  withoutAudio: number;
  contract?: unknown;
  verificationId: string | null;
  foreign: { upcs: unknown[]; isrcs: unknown[] };
  claimedByOthers: unknown[];
}

export interface TransferProgress {
  step: TransferStep;
  turn: TransferTurn;
  /** What to do now, for the list. */
  action: string;
  arrived: number;
  /** Releases that do move: without «Не переносим». */
  moving: number;
  /** Lines of the check that need a person's eye. */
  doubts: number;
}

export function transferDoubts(request: TransferStepInput): number {
  return [
    request.foreign.upcs.length + request.foreign.isrcs.length > 0,
    request.claimedByOthers.length > 0,
    !request.contract,
    !request.verificationId,
    request.releases.some((release) => !release.skipped && release.imprint !== TRANSFER_IMPRINT)
  ].filter(Boolean).length;
}

export function transferProgress(request: TransferStepInput): TransferProgress {
  const arrived = request.releases.filter((release) => release.boundReleaseId).length;
  const moving = request.releases.filter((release) => !release.skipped).length;
  const doubts = transferDoubts(request);
  const at = (step: TransferStep, turn: TransferTurn, action: string): TransferProgress => ({ step, turn, action, arrived, moving, doubts });
  switch (request.status) {
    case "review":
      return at("check", "admin", doubts > 0 ? "Проверить, есть вопросы" : "Проверить и отправить");
    case "changes":
      return at("check", "artist", "Артист исправляет");
    case "sent":
    case "transferring":
      if (request.releases.some(isTransferPending)) return at("arrive", "zvonko", arrived > 0 ? `В кабинете ${arrived} из ${moving}` : "Ждём релизы от Звонко");
      // Everything was taken out of the transfer: nothing to wait for, nothing to finish.
      if (!isTransferArrived(request)) return at("arrive", "admin", "Все релизы сняты с переноса");
      return request.withoutAudio > 0 ? at("audio", "admin", "Загрузить аудио") : at("finish", "admin", "Проверить площадки и закончить");
    case "done":
      return at("finish", "closed", "Перенесено");
    default:
      return at("check", "closed", "Отклонено");
  }
}
