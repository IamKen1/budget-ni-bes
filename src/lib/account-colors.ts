// Wallet card colors. Assigned by position in the account order (sortOrder),
// so the order on the Accounts page also decides each card's color — no DB
// column needed. Text on every one of these is white (all pass 4.5:1).
const CARD_COLORS = [
  "#c94f22", // orange
  "#2c2b30", // charcoal
  "#3d3a8c", // indigo
  "#a2471f", // rust
  "#0e6f62", // teal
  "#6b5a2e", // olive
  "#1f4fd1", // blue
  "#7a2e5c", // plum
];

export function accountColor(index: number): string {
  return CARD_COLORS[((index % CARD_COLORS.length) + CARD_COLORS.length) % CARD_COLORS.length];
}
