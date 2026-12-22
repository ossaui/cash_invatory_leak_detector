import type { Action, Item } from "./leak-detector";
export const money = (paise: number) =>
  "₹" + (paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const pct = (bps: number | null) =>
  bps === null ? "N/A" : (bps / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 }) + "%";
export const dateLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
export const actions = {
  liquidate: "Clear dead stock",
  pause: "Pause reorders",
  reprice: "Raise selling price",
  negotiate: "Review supplier cost",
};
export function instruction(a: Action, i: Item) {
  switch (a.type) {
    case "liquidate":
      return `No units sold in 90 days. Review clearance options for ${i.remainingQty} units at ${money(i.unitCost)} cost each.`;
    case "pause":
      return `Only one unit sold in 90 days. Pause orders until the remaining ${i.remainingQty} units sell down.`;
    case "reprice":
      return `Test ${money(i.targetPrice)} per unit${i.raiseBps === null ? "" : " (+" + pct(i.raiseBps) + ")"}. The estimate assumes another ${i.sales90} sales at unchanged cost.`;
    case "negotiate":
      return "Review the unit cost and selling price before the next order.";
  }
}
export function repricing(items: Item[]) {
  return items
    .filter((i) => i.alert && !i.dead && i.targetPrice > i.sellingPrice)
    .sort((a, b) => b.potential - a.potential);
}
