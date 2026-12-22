// Amounts in the engine are integer paise. Only the presentation layer converts to INR.
export class LedgerError extends Error {}
export type Row = {
  sku: string;
  date: string;
  unitsSold: number;
  remainingQty: number;
  unitCost: number;
  sellingPrice: number;
};
export type Item = Row & {
  sales90: number;
  dead: boolean;
  cashTiedUp: number;
  marginBps: number | null;
  costRose: boolean;
  belowFloor: boolean;
  alert: boolean;
  targetPrice: number;
  raiseBps: number | null;
  potential: number;
  previousCost: number | null;
};
export type Action = {
  sku: string;
  type: "liquidate" | "pause" | "reprice" | "negotiate";
  amount: number;
};
export type Month = { month: string; sales: number; cost: number; units: number };
export type Report = {
  asOf: string;
  thresholdBps: number;
  rowCount: number;
  cashTiedUp: number;
  marginLeaks: number;
  deadCount: number;
  items: Item[];
  months: Month[];
  actions: Action[];
};
export const MAX_ROWS = 30000;
const day = 86400000;
export function validDate(date: string) {
  return (
    /^(19|20)\d\d-\d\d-\d\d$/.test(date) &&
    Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date
  );
}
function safe(n: number) {
  if (!Number.isSafeInteger(n) || n < 0)
    throw new LedgerError("Amounts exceed the supported range.");
  return n;
}
function ceilRatio(a: number, b: number, d: number) {
  return safe(Number((BigInt(a) * BigInt(b) + BigInt(d) - 1n) / BigInt(d)));
}
const bySku = (a: { sku: string }, b: { sku: string }) =>
  a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0;
export function analyze(rows: Row[], thresholdBps = 1500, asOf?: string): Report {
  if (!rows.length || rows.length > MAX_ROWS) throw new LedgerError("Use 1 to 30,000 data rows.");
  if (!Number.isInteger(thresholdBps) || thresholdBps < 0 || thresholdBps >= 10000)
    throw new LedgerError("Choose a margin between 0 and 99.99%.");
  const groups = new Map<string, Row[]>(),
    monthly = new Map<string, Month>();
  let end = "";
  for (const [index, r] of rows.entries()) {
    if (
      !/^[a-zA-Z0-9][a-zA-Z0-9_.\/-]{0,47}$/.test(r.sku) ||
      !validDate(r.date) ||
      [r.unitsSold, r.remainingQty, r.sellingPrice, r.unitCost].some(
        (n) => !Number.isSafeInteger(n) || n < 0,
      )
    )
      throw new LedgerError(`Check SKU, date and non-negative values on data row ${index + 1}.`);
    if (r.date > end) end = r.date;
    const group = groups.get(r.sku) || [];
    group.push(r);
    groups.set(r.sku, group);
    const month = r.date.slice(0, 7);
    const m = monthly.get(month) || { month, sales: 0, cost: 0, units: 0 };
    m.sales = safe(m.sales + r.unitsSold * r.sellingPrice);
    m.cost = safe(m.cost + r.unitsSold * r.unitCost);
    m.units = safe(m.units + r.unitsSold);
    monthly.set(month, m);
  }
  if (groups.size > 1000) throw new LedgerError("Split the file into at most 1,000 SKUs.");
  asOf = asOf || end;
  if (!validDate(asOf) || asOf < end)
    throw new LedgerError("Use an end date on or after the last ledger entry.");
  const cutoff = Date.parse(asOf) - 89 * day;
  const items: Item[] = [],
    actions: Action[] = [];
  let cashTiedUp = 0,
    marginLeaks = 0,
    deadCount = 0;
  for (const group of groups.values()) {
    group.sort((a, b) => a.date.localeCompare(b.date));
    let sales90 = 0,
      prior: Row | undefined;
    for (const [i, row] of group.entries()) {
      if (Date.parse(row.date) >= cutoff) sales90 = safe(sales90 + row.unitsSold);
      const last = group[i - 1];
      if (!last) continue;
      const changed = last.unitCost !== row.unitCost || last.sellingPrice !== row.sellingPrice;
      if (last.date === row.date && (changed || last.remainingQty !== row.remainingQty))
        throw new LedgerError(
          "Conflicting daily snapshots. Use one closing stock, cost and price per SKU and day.",
        );
      if (changed) prior = last;
    }
    const r = group[group.length - 1],
      { sku, unitCost: c, sellingPrice: p } = r;
    const costRose = !!prior && prior.sellingPrice === p && prior.unitCost < c;
    const belowFloor = !p || BigInt(p - c) * 10000n < BigInt(p) * BigInt(thresholdBps);
    const alert = costRose || belowFloor;
    const dead = sales90 < 2 && r.remainingQty > 0;
    const tied = dead ? safe(c * r.remainingQty) : 0;
    const marginBps = p ? Math.round(((p - c) / p) * 10000) : null;
    if (marginBps !== null && !Number.isSafeInteger(marginBps))
      throw new LedgerError("Margin exceeds the supported range.");
    // Restore the previous margin on flat-price increases, subject to the floor.
    const targetPrice = alert
      ? Math.max(
          p,
          ceilRatio(c, 10000, 10000 - thresholdBps),
          costRose && prior?.unitCost ? ceilRatio(c, p, prior.unitCost) : 0,
        )
      : p;
    const raiseBps = p ? ceilRatio(targetPrice - p, 10000, p) : null;
    const potential = safe((targetPrice - p) * sales90);
    const item = {
      ...r,
      sales90,
      dead,
      cashTiedUp: tied,
      marginBps,
      costRose,
      belowFloor,
      alert,
      targetPrice,
      raiseBps,
      potential,
      previousCost: prior?.unitCost ?? null,
    };
    items.push(item);
    cashTiedUp = safe(cashTiedUp + tied);
    if (alert) marginLeaks++;
    if (dead) {
      deadCount++;
      actions.push({ sku, type: sales90 ? "pause" : "liquidate", amount: tied });
    } else if (alert) {
      actions.push({ sku, type: potential ? "reprice" : "negotiate", amount: potential });
    }
  }
  items.sort((a, b) => b.cashTiedUp - a.cashTiedUp || b.potential - a.potential || bySku(a, b));
  actions.sort((a, b) => b.amount - a.amount || bySku(a, b));
  return {
    asOf,
    thresholdBps,
    rowCount: rows.length,
    cashTiedUp,
    marginLeaks,
    deadCount,
    items,
    months: Array.from(monthly.values()).sort((a, b) => a.month.localeCompare(b.month)),
    actions: actions.slice(0, 5),
  };
}
