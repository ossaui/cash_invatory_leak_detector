import { fromBufferPromise } from "yauzl";
import { SaxesParser } from "saxes";
import { LedgerError, MAX_ROWS } from "./leak-detector";

// Read cell values only. No formulas, external relationships, macros or disk extraction.
export async function workbook(buffer: Buffer) {
  const zip = await fromBufferPromise(buffer, { lazyEntries: true });
  const files = new Map<string, string>();
  let size = 0;
  try {
    if (zip.entryCount > 256) throw new LedgerError("Too many workbook parts.");
    for await (const entry of zip.eachEntry()) {
      if (!/^xl\/(sharedStrings|workbook|worksheets\/[^/]+)\.xml$/.test(entry.fileName)) continue;
      if (files.has(entry.fileName) || entry.uncompressedSize + size > 16000000)
        throw new LedgerError("Workbook too large or invalid. Try CSV.");
      const stream = await zip.openReadStreamPromise(entry);
      const pieces: Buffer[] = [];
      for await (const chunk of stream) {
        size += chunk.length;
        if (size > 16000000) throw new LedgerError("Expanded workbook exceeds 16 MB.");
        pieces.push(chunk);
      }
      files.set(entry.fileName, Buffer.concat(pieces).toString("utf8"));
    }
  } finally {
    zip.close();
  }
  const sheets = [...files.keys()].filter((name) => name.startsWith("xl/worksheets/"));
  if (sheets.length !== 1) throw new LedgerError("Export a single worksheet as XLSX or CSV.");
  if (/date1904=["'](?:true|1)["']/.test(files.get("xl/workbook.xml") || ""))
    throw new LedgerError("Export workbooks with 1904 dates to ISO-date CSV.");
  const shared: string[] = [],
    rows: string[][] = [];
  const parser = () => {
    const xml = new SaxesParser({ xmlns: true });
    xml.on("doctype", () => {
      throw new LedgerError("Workbook contains unsupported XML.");
    });
    return xml;
  };
  let capture = false,
    value = "";
  const strings = parser();
  strings.on("opentag", (t) => {
    if (t.local === "si") value = "";
    capture = t.local === "t";
  });
  strings.on("text", (text) => {
    if (capture) value += text;
  });
  strings.on("closetag", (t) => {
    capture = false;
    if (t.local === "si") {
      if (shared.length > 250000 || value.length > 4096)
        throw new LedgerError("Shared strings exceed limits.");
      shared.push(value);
    }
  });
  if (files.has("xl/sharedStrings.xml")) strings.write(files.get("xl/sharedStrings.xml")!).close();
  let row: string[] = [],
    col = 0,
    type = "";
  const cells = parser();
  cells.on("opentag", (t) => {
    if (t.local === "row") row = [];
    if (t.local === "f")
      throw new LedgerError("Paste values in place of formulas before uploading.");
    if (t.local === "c") {
      const ref = t.attributes.r?.value || "";
      const letters = /^([A-Z]{1,2})\d+$/.exec(ref)?.[1] || "";
      col = Array.from(letters).reduce((n, c) => 26 * n + c.charCodeAt(0) - 64, 0) - 1;
      if (col < 0 || col >= 64 || col in row)
        throw new LedgerError("Check Excel columns. Up to 64 are supported.");
      type = t.attributes.t?.value || "n";
      value = "";
    }
    capture = t.local === "t" || t.local === "v";
  });
  cells.on("text", (text) => {
    if (capture) value += text;
  });
  cells.on("closetag", (t) => {
    capture = false;
    if (t.local === "c") {
      if (value.length > 4096 || !["n", "s", "inlineStr", "str", "d", "b"].includes(type))
        throw new LedgerError("Invalid cell. Paste values and remove Excel errors.");
      row[col] = type === "s" ? (shared[Number(value)] ?? "") : value;
    }
    if (t.local === "row" && row.some((v) => v.trim())) {
      if (rows.length > MAX_ROWS)
        throw new LedgerError("Keep the worksheet below 30,001 data rows.");
      rows.push(row);
    }
  });
  cells.write(files.get(sheets[0])!).close();
  return rows;
}
