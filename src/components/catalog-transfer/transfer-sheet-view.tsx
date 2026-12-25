import * as React from "react";
import Link from "next/link";

import { TRANSFER_CODE_COLUMN, TRANSFER_SHEET_COLUMNS, ruDate, transferSheetRow, type CatalogTransferRelease, type CatalogTransferTrack } from "@/lib/catalog-transfer-shared";
import { cn } from "@/lib/utils";

/** Where «II. Трек-лист» begins. */
const TRACK_PART = 9;
const DATES = new Set([7, 27]);
const CODES = new Set([13, 14]);
const WIDE = new Set([1, 2, 8, 16, 17, 18, 19, 20]);

interface TransferSheetViewProps {
  releases: CatalogTransferRelease[];
  /** Extra class for a cell that needs attention; the column is counted from 0. */
  mark?: (release: CatalogTransferRelease, track: CatalogTransferTrack, column: number) => string | undefined;
  /** Where the release's title leads. */
  releaseHref?: (release: CatalogTransferRelease) => string | null;
}

/** The transfer sheet on the screen: the Excel file's columns in the same order, without «ПО КОД». */
export function TransferSheetView({ releases, mark, releaseHref }: TransferSheetViewProps) {
  return (
    <div className="max-h-[560px] overflow-auto rounded-[14px] border border-white/[0.08]" tabIndex={0} role="region" aria-label="Таблица переноса">
      <table className="w-max border-separate border-spacing-0 text-left text-[12.5px]">
        <thead className="sticky top-0 z-20 bg-[#1b1c24]">
          <tr className="text-[13px] font-semibold text-white">
            <th colSpan={TRACK_PART} className="px-3 pb-1 pt-3">
              <span className="sticky left-3">I. Релиз</span>
            </th>
            <th colSpan={TRANSFER_SHEET_COLUMNS.length - TRACK_PART - 1} className="border-l border-white/[0.14] px-3 pb-1 pt-3">
              <span className="sticky left-3">II. Трек-лист</span>
            </th>
          </tr>
          <tr className="align-bottom text-white/45">
            {TRANSFER_SHEET_COLUMNS.map((name, col) => col === TRANSFER_CODE_COLUMN ? null : (
              <th key={col} className={cn("max-w-[130px] border-b border-white/[0.12] px-3 pb-2.5 pt-1 font-medium leading-[1.35]", col === TRACK_PART && "border-l border-l-white/[0.14]")}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {releases.map((release, r) =>
            release.tracks.map((track, t) => (
              <tr key={`${r}.${t}`} className="align-top text-white/80 [@media(hover:hover)]:hover:bg-white/[0.03]">
                {transferSheetRow(release, track, r, t).map((cell, col) => {
                  if (col === TRANSFER_CODE_COLUMN) return null;
                  const href = col === 1 ? releaseHref?.(release) : null;
                  const shown = DATES.has(col) ? ruDate(String(cell)) : String(cell);
                  return (
                    <td
                      key={col}
                      className={cn(
                        "border-t px-3 py-2",
                        t === 0 && r > 0 ? "border-t-white/[0.16]" : "border-t-white/[0.05]",
                        r === 0 && t === 0 && "border-t-0",
                        WIDE.has(col) ? "min-w-[140px] max-w-[240px]" : "whitespace-nowrap",
                        (CODES.has(col) || typeof cell === "number" || DATES.has(col)) && "tabular-nums",
                        col === TRACK_PART && "border-l border-l-white/[0.14]",
                        mark?.(release, track, col)
                      )}
                    >
                      {href ? (
                        <Link href={href} className="text-emerald-200 hover:text-white">
                          {shown}
                        </Link>
                      ) : (
                        shown || <span className="text-white/20">пусто</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
