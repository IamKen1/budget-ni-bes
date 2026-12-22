"use client";

import { formatMoney, formatMoneyCompact } from "@/lib/format";
import { useBalanceVisibility } from "@/components/BalanceVisibilityContext";

export function MaskableAmount({
  value,
  className,
  compact = false,
}: {
  value: number;
  className?: string;
  /** Short form for tight spots, e.g. ₱1.7k. */
  compact?: boolean;
}) {
  const { visible } = useBalanceVisibility();
  if (compact) return <span className={className}>{visible ? formatMoneyCompact(value) : "•••"}</span>;
  return <span className={className}>{visible ? formatMoney(value) : "₱ • • • • •"}</span>;
}
