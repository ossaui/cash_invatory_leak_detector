import test from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { analyze, LedgerError, type Row } from "../src/lib/leak-detector";
import { parseLedger } from "../src/lib/ledger";
import { sample } from "../src/lib/sample";
import { GET as template } from "../src/app/sample.csv/route";

const row: Row = {
  sku: "A",
  date: "2026-04-01",
  unitsSold: 0,
  remainingQty: 8,
  unitCost: 1005,
  sellingPrice: 1200,
};
test("90 calendar days, out-of-order rows, latest snapshot and two sales boundary", () => {
  const start = { ...row, date: "2026-01-02", unitsSold: 1, remainingQty: 25 };
  const old = { ...row, date: "2026-01-01", unitsSold: 11 };
  const report = analyze([row, old, start]);
  assert.equal(report.items[0].sales90, 1);
  assert.equal(report.cashTiedUp, 8040);
  assert.equal(report.actions[0].type, "pause");
  assert.equal(analyze([start, { ...row, unitsSold: 1 }]).deadCount, 0);
  assert.equal(analyze([{ ...row, remainingQty: 0 }]).deadCount, 0);
  assert.equal(analyze([start], 1500, "2026-04-02").actions[0].type, "liquidate");
});
test("flat prices with rising costs persist through unchanged snapshots, margin floor uses exact ratios", () => {
  const then = { ...row, date: "2026-02-01", unitCost: 900 };
  const now = { ...row, unitsSold: 10 };
  const r = analyze([now, then, { ...now, date: "2026-03-01", unitsSold: 0 }]);
  assert.equal(r.marginLeaks, 1);
  assert.equal(r.items[0].belowFloor, false);
  assert.equal(r.items[0].targetPrice, 1340);
  assert.equal(r.items[0].potential, 1400);
  assert.equal(analyze([{ ...row, unitCost: 1020 }]).marginLeaks, 0);
  assert.equal(analyze([{ ...row, unitCost: 1021 }]).marginLeaks, 1);
  assert.equal(analyze([row], 2000).marginLeaks, 1);
  assert.equal(analyze([{ ...row, sellingPrice: 0 }]).items[0].marginBps, null);
  assert.equal(analyze([then, { ...now, sellingPrice: 1300 }]).marginLeaks, 0);
});
test("invalid dates, incomplete/ambiguous input and overflow fail closed", () => {
  for (const candidate of [
    { date: "2026-02-29" },
    { unitCost: -10 },
    { remainingQty: 1.2 },
    { remainingQty: Number.MAX_SAFE_INTEGER },
    { sku: "" },
  ])
    assert.throws(() => analyze([{ ...row, ...candidate }]), LedgerError);
  assert.throws(() => analyze([row, { ...row, remainingQty: 3 }]), LedgerError);
  assert.throws(() => analyze([row], 10000), LedgerError);
  assert.throws(() => analyze([row], 1500, "2026-03-31"), LedgerError);
});
test("CSV sample reproduces the visible dashboard, unique top-five actions and monthly sums", async () => {
  const csv = Buffer.from(await template().arrayBuffer());
  const result = analyze(await parseLedger(csv, "csv"));
  assert.deepEqual(result, sample().report);
  assert.equal(result.cashTiedUp, 26124000);
  assert.equal(result.months[0].sales, 34741500);
  assert.equal(new Set(result.actions.map((a) => a.sku)).size, 5);
  assert.ok(result.actions.every((a, i) => i === 0 || a.amount <= result.actions[i - 1].amount));
});
test("reject malformed currency, duplicate columns and invalid extensions", async () => {
  const csv = "sku,date,unitsSold,remainingQty,unitCost,sellingPrice\nA,2026-04-01,1,4,10.555,19";
  const parsed = await parseLedger(Buffer.from(csv), "csv");
  assert.throws(() => analyze(parsed), LedgerError);
  await assert.rejects(
    parseLedger(Buffer.from(csv.replace("unitCost", "price")), "csv"),
    LedgerError,
  );
  await assert.rejects(parseLedger(Buffer.from(csv), "xls"), LedgerError);
});
test("Excel shared strings, inline text, serial dates, blank cells and formulas", async () => {
  const header = ["sku", "date", "unitsSold", "remainingQty", "unitCost", "sellingPrice"];
  const serial = Date.parse(row.date) / 86400000 + 25569;
  const data = ["A", serial, 0, 8, 10.05, 12];
  const sheet = (formula = false) =>
    Buffer.from(
      zipSync({
        "xl/sharedStrings.xml": strToU8("<sst><si><t>A</t></si></sst>"),
        "xl/worksheets/sheet1.xml": strToU8(
          `<worksheet><sheetData><row>${header.map((s, k) => `<c r="${"ABCDEF"[k]}1" t="inlineStr"><is><t>${s}</t></is></c>`).join("")}</row><row><c r="A2" t="s"><v>0</v></c>${data
            .slice(1)
            .map((n, k) => `<c r="${"BCDEF"[k]}2">${formula ? "<f>1+1</f>" : ""}<v>${n}</v></c>`)
            .join("")}</row></sheetData></worksheet>`,
        ),
      }),
    );
  assert.deepEqual(await parseLedger(sheet(), "xlsx"), [row]);
  await assert.rejects(parseLedger(sheet(true), "xlsx"), LedgerError);
});
