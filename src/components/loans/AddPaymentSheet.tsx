"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { SerializedAccount, SerializedCategory } from "@/lib/queries";
import { AddLoanPaymentForm, type LoanPaymentDefaults } from "@/components/AddLoanPaymentForm";

type SheetState = { open: false } | { open: true; defaults?: LoanPaymentDefaults; key: number };

const SheetContext = createContext<{ openSheet: (payee?: string) => void } | null>(null);

/** Holds the "Add upcoming payment" sheet for the Loans page. `templates` maps a
 * payee to its next payment's prefilled values (built from its latest one). */
export function AddPaymentSheetProvider({
  accounts,
  categories,
  templates,
  children,
}: {
  accounts: SerializedAccount[];
  categories: SerializedCategory[];
  templates: LoanPaymentDefaults[];
  children: ReactNode;
}) {
  const [state, setState] = useState<SheetState>({ open: false });
  const close = () => setState({ open: false });
  const openSheet = (payee?: string) =>
    // A new key remounts the form so the picked loan's values are applied.
    setState((prev) => ({
      open: true,
      defaults: templates.find((t) => t.payee === payee),
      key: (prev.open ? prev.key : 0) + 1,
    }));

  useEffect(() => {
    if (!state.open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setState({ open: false });
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [state.open]);

  return (
    <SheetContext.Provider value={{ openSheet }}>
      {children}
      {state.open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 lg:items-center lg:p-4" onClick={close}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-payment-title"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-white px-4 pb-[max(env(safe-area-inset-bottom),1rem)] pt-3 shadow-xl dark:bg-zinc-900 lg:max-w-md lg:rounded-3xl lg:pb-5"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-zinc-200 dark:bg-zinc-700 lg:hidden" aria-hidden />
            <div className="mb-3 flex items-center justify-between">
              <h2 id="add-payment-title" className="text-base font-bold">
                {state.defaults ? `Next payment · ${state.defaults.payee}` : "Add upcoming payment"}
              </h2>
              <button
                type="button"
                onClick={close}
                aria-label="Close"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
              >
                <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
                  <path d="M18 6 6 18M6 6l12 12" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" />
                </svg>
              </button>
            </div>

            {templates.length > 0 && (
              <div className="mb-3">
                <p className="mb-1.5 text-[0.6875rem] font-medium text-zinc-500 dark:text-zinc-400">
                  Same as an existing loan or bill
                </p>
                <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4">
                  {templates.map((t) => {
                    const on = state.defaults?.payee === t.payee;
                    return (
                      <button
                        key={t.payee}
                        type="button"
                        onClick={() => openSheet(t.payee)}
                        aria-pressed={on}
                        className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${
                          on
                            ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                            : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                        }`}
                      >
                        {t.payee}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <AddLoanPaymentForm
              key={state.key}
              accounts={accounts}
              categories={categories}
              defaults={state.defaults}
              onSaved={close}
              bare
            />
          </div>
        </div>
      )}
    </SheetContext.Provider>
  );
}

function useSheet() {
  const ctx = useContext(SheetContext);
  if (!ctx) throw new Error("Must be inside AddPaymentSheetProvider");
  return ctx;
}

export function AddPaymentButton() {
  const { openSheet } = useSheet();
  return (
    <button
      type="button"
      onClick={() => openSheet()}
      className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition active:scale-95"
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4" aria-hidden>
        <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" />
      </svg>
      Add
    </button>
  );
}

export function AddNextButton({ payee, label = "Add next payment" }: { payee: string; label?: string }) {
  const { openSheet } = useSheet();
  return (
    <button
      type="button"
      onClick={() => openSheet(payee)}
      className="rounded-full bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-700 transition active:scale-95 dark:bg-zinc-800 dark:text-zinc-200"
    >
      + {label}
    </button>
  );
}
