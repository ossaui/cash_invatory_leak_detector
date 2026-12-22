import { parse } from "csv-parse/sync";
import { LedgerError, MAX_ROWS, type Row } from "./leak-detector";
import { workbook } from "./workbook";
export const LIMIT = 4000000;
export function decimal(text: string) {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  return m ? Number(m[1] + (m[2] || "").padEnd(2, "0")) : NaN;
}
function integer(s: string) {
  return /^\d+$/.test(s) ? Number(s) : NaN;
}
const aliases = {
  sku: ["sku", "productid", "itemcode"],
  date: ["date", "saledate", "transactiondate"],
  unitsSold: ["unitssold", "salesqty", "qtysold", "quantitysold", "sales"],
  remainingQty: ["remainingqty", "stockonhand", "remainingquantity", "stock", "closingstock"],
  unitCost: ["unitcost", "costprice", "cost"],
  sellingPrice: ["sellingprice", "saleprice", "unitprice", "price"],
};
export function readRows(data: string[][], excel = false): Row[] {
  const [header, ...lines] = data;
  if (!header || header.length > 64)
    throw new LedgerError("Use a header row and at most 64 columns.");
  const keys = Array.from(header, (s) => (s || "").trim().toLowerCase().replace(/[ _-]/g, ""));
  const column = (name: keyof typeof aliases) => {
    const matches = keys.flatMap((s, i) => (aliases[name].includes(s) ? [i] : []));
    if (matches.length !== 1)
      throw new LedgerError(`Expected one ${name} column. Check the sample CSV.`);
    return matches[0];
  };
  const sku = column("sku"),
    date = column("date"),
    cost = column("unitCost"),
    price = column("sellingPrice"),
    sold = column("unitsSold"),
    qty = column("remainingQty");
  return lines.map((row) => {
    const at = (n: number) => (row[n] || "").trim();
    let iso = at(date);
    if (excel && /^\d{1,5}$/.test(iso) && Number(iso) > 60)
      iso = new Date((Number(iso) - 25569) * 86400000).toISOString().slice(0, 10);
    return {
      sku: at(sku).toUpperCase(),
      date: iso,
      unitCost: decimal(at(cost)),
      sellingPrice: decimal(at(price)),
      unitsSold: integer(at(sold)),
      remainingQty: integer(at(qty)),
    };
  });
}
export async function parseLedger(bytes: Buffer, extension: string) {
  if (!bytes.length || bytes.length > LIMIT)
    throw new LedgerError("Choose a non-empty file up to 4 MB.");
  try {
    if (extension === "xlsx") return readRows(await workbook(bytes), true);
    if (extension !== "csv") throw new LedgerError("Use .csv or .xlsx files.");
    const rows = parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes), {
      bom: true,
      skip_empty_lines: true,
      trim: true,
      max_record_size: 16384,
      to: MAX_ROWS + 2,
      on_record: (r: string[]) => {
        if (r.length > 64) throw new LedgerError("Use at most 64 columns.");
        return r;
      },
    });
    return readRows(rows);
  } catch (error) {
    if (error instanceof LedgerError) throw error;
    throw new LedgerError("Cannot read this ledger. Check the header, file type and row lengths.");
  }
}
