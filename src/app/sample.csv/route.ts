import { sampleRows } from "@/lib/sample";
export function GET() {
  const rows = sampleRows().map((r) =>
    [r.sku, r.date, r.unitsSold, r.remainingQty, r.unitCost / 100, r.sellingPrice / 100].join(","),
  );
  return new Response(
    ["sku,date,unitsSold,remainingQty,unitCost,sellingPrice", ...rows].join("\r\n"),
    {
      headers: {
        "Content-Type": "text/csv",
        "Content-Disposition": 'attachment; filename="folio-sample.csv"',
      },
    },
  );
}
