"use client";

import { useRef, useState, useTransition } from "react";
import { scanSheet, logScannedRow, type ScanResult, type ScanRow } from "@/lib/actions/scan-sheet";
import { formatMoney } from "@/lib/format";
import { useUndoToast } from "@/components/ToastContext";

export function ScanSheetButton() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<ScanResult | null>(null);
  const [loggedRows, setLoggedRows] = useState<Set<string>>(new Set());

  function handlePick() {
    inputRef.current?.click();
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setResult(null);
    setLoggedRows(new Set());
    const formData = new FormData();
    formData.append("file", file);
    startTransition(async () => {
      const res = await scanSheet(formData);
      setResult(res);
    });
    e.target.value = "";
  }

  return (
    <div className="flex flex-col gap-3">
      <input ref={inputRef} type="file" accept=".xlsx" className="hidden" onChange={handleFile} />
      <button
        type="button"
        onClick={handlePick}
        disabled={isPending}
        className="flex w-full items-center gap-3 rounded-2xl border border-zinc-200 bg-white px-4 py-3 text-left shadow-sm transition active:scale-[0.99] disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-900"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
          <svg viewBox="0 0 24 24" fill="none" className="h-[1.125rem] w-[1.125rem]" aria-hidden>
            <path
              d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-13ZM4 10h16M4 15h16M10 10v10"
              stroke="currentColor"
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{isPending ? "Scanning…" : "Check against the sheet"}</span>
          <span className="block text-[0.6875rem] leading-snug text-zinc-400">
            Upload JenKen Family.xlsx to see what’s different. Nothing changes on its own.
          </span>
        </span>
        <svg viewBox="0 0 24 24" fill="none" className="h-[1.125rem] w-[1.125rem] shrink-0 text-zinc-300 dark:text-zinc-600" aria-hidden>
          <path
            d="m9 6 6 6-6 6"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {result?.error && (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-600 dark:bg-red-950/30 dark:text-red-400">
          {result.error}
        </p>
      )}

      {result && !result.error && (
        <div className="flex flex-col gap-3">
          <p className="px-1 text-xs text-zinc-400">
            {result.totalRows} rows in sheet · {result.matched} already match · {result.missingFromApp?.length ?? 0}{" "}
            missing here · {result.extraInApp?.length ?? 0} not found in sheet
            {result.possibleTransfers && result.possibleTransfers.length > 0
              ? ` · ${result.possibleTransfers.length} possible transfer${result.possibleTransfers.length === 1 ? "" : "s"} to verify`
              : ""}
          </p>

          {result.missingFromApp && result.missingFromApp.length > 0 && (
            <ResultGroup
              title="In the sheet, not logged here"
              tone="amber"
              rows={result.missingFromApp}
              loggedRows={loggedRows}
              onLogged={(key) => setLoggedRows((prev) => new Set(prev).add(key))}
            />
          )}

          {result.possibleTransfers && result.possibleTransfers.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-900/40 dark:bg-amber-950/20">
              <p className="px-1 pb-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
                Possible transfers — verify manually ({result.possibleTransfers.length})
              </p>
              <p className="px-1 pb-2 text-[0.6875rem] text-amber-700/80 dark:text-amber-400/70">
                These look like Maribank ↔ Cash on Hand transfers already recorded here under a different amount
                grouping. No one-tap logging for these — check Transfers before adding anything, to avoid
                double-counting.
              </p>
              <ResultGroup title="" tone="amber" rows={result.possibleTransfers} hideTitle />
            </div>
          )}

          {result.extraInApp && result.extraInApp.length > 0 && (
            <ResultGroup title="Logged here, not found in the sheet" tone="zinc" rows={result.extraInApp} />
          )}

          {result.missingFromApp?.length === 0 &&
            result.extraInApp?.length === 0 &&
            (result.possibleTransfers?.length ?? 0) === 0 && (
              <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400">
                Everything matches — no differences found.
              </p>
            )}
        </div>
      )}
    </div>
  );
}

function rowKey(r: ScanRow, i: number) {
  return r.id ?? `${r.row}-${i}`;
}

function ResultGroup({
  title,
  tone,
  rows,
  loggedRows,
  onLogged,
  hideTitle,
}: {
  title: string;
  tone: "amber" | "zinc";
  rows: ScanRow[];
  loggedRows?: Set<string>;
  onLogged?: (key: string) => void;
  hideTitle?: boolean;
}) {
  return (
    <div
      className={
        hideTitle
          ? "flex flex-col gap-1"
          : "rounded-2xl border border-zinc-200 bg-white p-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
      }
    >
      {!hideTitle && (
        <p
          className={`px-1 pb-2 text-xs font-semibold ${
            tone === "amber" ? "text-amber-600 dark:text-amber-400" : "text-zinc-500 dark:text-zinc-400"
          }`}
        >
          {title} ({rows.length})
        </p>
      )}
      <div className="flex flex-col gap-1">
        {rows.map((r, i) => (
          <ScanRowItem key={rowKey(r, i)} rowKey={rowKey(r, i)} row={r} logged={loggedRows?.has(rowKey(r, i))} onLogged={onLogged} />
        ))}
      </div>
    </div>
  );
}

function ScanRowItem({
  rowKey,
  row,
  logged,
  onLogged,
}: {
  rowKey: string;
  row: ScanRow;
  logged?: boolean;
  onLogged?: (key: string) => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { showUndo } = useUndoToast();
  const canLog = !!onLogged;

  return (
    <div className="flex items-center justify-between gap-2 rounded-xl px-2 py-2 text-xs">
      <div className="min-w-0">
        <p className="truncate font-medium">
          {row.date} · {row.account} · {row.entryType.toLowerCase().replace("_", " ")}
          {row.category ? ` · ${row.category}` : ""}
        </p>
        {row.note && <p className="truncate text-zinc-400">{row.note}</p>}
        {error && <p className="text-red-500">{error}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="font-semibold">{formatMoney(row.amount)}</span>
        {canLog &&
          (logged ? (
            <span className="text-[0.6875rem] font-medium text-emerald-600 dark:text-emerald-400">Logged</span>
          ) : (
            <button
              type="button"
              disabled={isPending}
              onClick={() => {
                startTransition(async () => {
                  const res = await logScannedRow(row);
                  if (res.error) setError(res.error);
                  else {
                    onLogged?.(rowKey);
                    if (res.activityId) showUndo(res.activityId, "Logged from sheet");
                  }
                });
              }}
              className="rounded-full bg-emerald-600 px-2.5 py-1 text-[0.6875rem] font-semibold text-white transition active:scale-95 disabled:opacity-50"
            >
              {isPending ? "…" : "Log this"}
            </button>
          ))}
      </div>
    </div>
  );
}
