import { analyze, type Row } from "./leak-detector";
// Fictional daily sales and closing-stock snapshots, shared by the public demo and CSV template.
export function sampleRows() {
  const rows: Row[] = [];
  const products = [
    [402, 1750, 2450, 80, 0],
    [118, 850, 1050, 56, 1],
    [237, 440, 620, 78, 0],
    [315, 560, 780, 34, 0],
    [506, 380, 550, 36, 1],
    [264, 300, 450, 22, 0],
    [710, 1200, 1320, 90, 34],
    [826, 780, 850, 68, 53],
    [143, 650, 790, 76, 48],
    [392, 435, 490, 93, 58],
    [673, 1600, 2200, 43, 16],
    [451, 420, 600, 110, 63],
    [558, 210, 340, 53, 84],
    [219, 100, 165, 120, 135],
    [834, 850, 1100, 65, 42],
    [905, 1400, 1950, 88, 18],
    [102, 650, 900, 110, 60],
    [326, 580, 840, 100, 55],
    [702, 245, 380, 78, 41],
    [621, 300, 500, 58, 28],
    [203, 125, 190, 156, 114],
    [585, 760, 990, 35, 34],
    [103, 200, 300, 76, 40],
    [871, 250, 370, 53, 32],
  ];
  const curve = [0.54, 0.7, 0.59, 0.87, 0.77, 1.01, 0.87, 0.93, 0.82, 1.02, 0.93, 1.2];
  for (const [i, [sku, cost, price, stock, units]] of products.entries()) {
    for (const [j, factor] of curve.entries()) {
      const unitsSold =
        units < 2 ? (j < 9 ? 5 + ((i + j) % 8) : j === 10 ? units : 0) : Math.round(units * factor);
      const unitCost = cost - (j < 9 && [710, 826, 143, 392].includes(sku) ? 100 : 0);
      rows.push({
        sku: "SKU-" + sku,
        date: `2026-${String(j + 1).padStart(2, "0")}-20`,
        unitsSold,
        unitCost: unitCost * 100,
        sellingPrice: price * 100,
        remainingQty: stock + (11 - j) * 2,
      });
    }
  }
  return rows;
}
export const sample = () => ({ datasetId: "sample", report: analyze(sampleRows()) });
