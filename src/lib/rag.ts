import type { Report } from "./leak-detector";
import type { Scope, Sql } from "./db";
import { actions, instruction, money, pct, repricing } from "./format";
import { embed, normalize, tokens, similarity, semanticIntent } from "./embedding";

export type Fact = { source_id: string; content: string; citation: string };
export type Chunk = Fact & { embedding: number[] };
export function chunks(r: Report) {
  const docs: Chunk[] = [];
  function add(source_id: string, content: string, citation: string, keywords: string) {
    docs.push({ source_id, content, citation, embedding: embed(keywords + " " + content) });
  }
  const period = "90 days ending " + r.asOf;
  add(
    "overview",
    `The ledger contains ${r.rowCount} rows across ${r.items.length} SKUs. ${r.deadCount} have slow or dead stock and ${r.marginLeaks} have margin alerts.`,
    "Report • " + r.asOf,
    "ledger overview summary report",
  );
  add(
    "cash",
    `${money(r.cashTiedUp)} is tied up at cost across ${r.deadCount} SKUs with fewer than two units sold in the ${period}. This is stock value, not expected proceeds.`,
    "Dead stock • " + money(r.cashTiedUp),
    "cash trapped unsold inventory total",
  );
  add(
    "margin",
    `${r.marginLeaks} SKUs triggered alerts. The margin floor is ${pct(r.thresholdBps)}. Flat prices with rising costs also trigger alerts.`,
    "Margin floor • " + pct(r.thresholdBps),
    "margin erosion profit leaks",
  );
  const price = repricing(r.items);
  add(
    "reprice",
    price.length
      ? `${price.length} active SKUs have a higher target price. They are ranked by potential gross gain at the last 90 days’ volume, assuming unchanged costs.`
      : "No active SKU has a higher target price. Review clearance before repricing slow stock.",
    "Repricing • " + price.length + " SKUs",
    "pricing raise reprice top",
  );
  const rank = new Map(price.slice(0, 5).map((i, k) => [i.sku, k + 1]));
  for (const [k, i] of r.items.entries()) {
    const reason = i.costRose
      ? ` Cost rose from ${money(i.previousCost!)} at a flat selling price.`
      : "";
    add(
      "sku:" + i.sku,
      `${i.sku} sold ${i.sales90} units in the ${period}. Closing stock: ${i.remainingQty} units at ${money(i.unitCost)} cost and ${money(i.sellingPrice)} selling price. Gross margin: ${pct(i.marginBps)}.${reason}${!i.dead && i.targetPrice > i.sellingPrice ? " Target selling price: " + money(i.targetPrice) + "." : ""}${i.dead ? " Cash tied up: " + money(i.cashTiedUp) + "." : ""}`,
      i.sku + " • " + (i.dead ? money(i.cashTiedUp) + " tied up" : pct(i.marginBps) + " margin"),
      i.sku,
    );
    if (i.dead && k < 5)
      add(
        "dead:" + k,
        `${i.sku} has ${i.remainingQty} units left at ${money(i.unitCost)} each and ${i.sales90} sold in 90 days. ${i.sales90 ? "Pause reorders." : "Review for clearance."}`,
        i.sku + " • " + money(i.cashTiedUp) + " tied up",
        "cash trapped stock",
      );
    if (rank.has(i.sku))
      add(
        "price:" + rank.get(i.sku),
        `${i.sku} — test ${money(i.targetPrice)} instead of ${money(i.sellingPrice)}${i.raiseBps === null ? "" : " (+" + pct(i.raiseBps) + ")"}. Potential gross gain: ${money(i.potential)}.`,
        i.sku + " • " + pct(i.marginBps) + " margin",
        "top reprice items",
      );
  }
  const flagged = r.items
    .filter((i) => i.alert)
    .sort((a, b) => Number(b.costRose) - Number(a.costRose) || b.potential - a.potential);
  for (const [k, i] of flagged.slice(0, 5).entries())
    add(
      "alert:" + k,
      `${i.sku} has a ${pct(i.marginBps)} gross margin.${i.costRose ? " Cost rose at a flat price." : ""}${i.belowFloor ? " Review the margin floor." : ""}`,
      i.sku + " • " + money(i.unitCost) + " cost",
      "margin erosion",
    );
  const vendor = flagged[0];
  add(
    "vendor",
    vendor
      ? `Hi, could we review the current ${money(vendor.unitCost)} unit cost for ${vendor.sku}? Our gross margin is ${pct(vendor.marginBps)}. Could you share your best revised rate and any volume discounts before our next order? Thanks!`
      : "No SKU has a margin alert to support a supplier negotiation right now.",
    vendor ? vendor.sku + " • " + money(vendor.unitCost) + " cost" : "Margin alerts • 0",
    "supplier vendor whatsapp negotiation message",
  );
  r.actions.forEach((a, k) => {
    const i = r.items.find((i) => i.sku === a.sku)!;
    add(
      "win:" + k,
      actions[a.type] + " for " + i.sku + ". " + instruction(a, i),
      i.sku + " • " + money(a.amount) + (i.dead ? " at cost" : " potential"),
      "quick wins recovery actions",
    );
  });
  if (!r.actions.length)
    add(
      "win:0",
      "There are no flagged actions in this report.",
      "Quick wins • 0",
      "quick wins actions",
    );
  const leaders = r.items
    .slice()
    .sort((a, b) => b.sales90 - a.sales90)
    .slice(0, 5);
  add(
    "leaders",
    "Top SKUs by units sold in the last 90 days: " +
      leaders.map((i) => i.sku + " (" + i.sales90 + ")").join(", ") +
      ".",
    "Units sold • 90 days",
    "top sales best sellers",
  );
  for (const m of r.months) {
    add(
      "month:" + m.month,
      `${m.month}: ${m.units} units sold, ${money(m.sales)} in sales, ${money(m.cost)} cost of sales and ${money(m.sales - m.cost)} gross profit.`,
      m.month + " • " + money(m.sales) + " sales",
      "monthly revenue trend sales profit",
    );
  }
  return docs;
}

export async function saveReport(sql: Sql, scope: Scope, report: Report, docs: Chunk[]) {
  const { userId, datasetId } = scope;
  await sql.query("SELECT user_id FROM folio.workspaces WHERE user_id=$1 FOR UPDATE", [userId]);
  await sql.query(
    `INSERT INTO folio.datasets(user_id,dataset_id,cash_tied_up_paise,margin_leaks,dead_count,summary)
    VALUES($1,$2,$3,$4,$5,$6::jsonb)`,
    [
      userId,
      datasetId,
      report.cashTiedUp,
      report.marginLeaks,
      report.deadCount,
      JSON.stringify(report),
    ],
  );
  for (let offset = 0; offset < docs.length; offset += 100) {
    await sql.query(
      `INSERT INTO folio.document_chunks(user_id,dataset_id,source_id,content,citation,embedding)
      SELECT $1,$2,x.source_id,x.content,x.citation,x.embedding::text::vector
      FROM jsonb_to_recordset($3::jsonb) AS x(source_id text,content text,citation text,embedding jsonb)
      ON CONFLICT(user_id,dataset_id,source_id) DO UPDATE SET
      content=excluded.content,citation=excluded.citation,embedding=excluded.embedding`,
      [userId, datasetId, JSON.stringify(docs.slice(offset, offset + 100))],
    );
  }
  await sql.query("UPDATE folio.workspaces SET active_dataset_id=$2 WHERE user_id=$1", [
    userId,
    datasetId,
  ]);
  await sql.query("DELETE FROM folio.datasets WHERE user_id=$1 AND dataset_id<>$2", [
    userId,
    datasetId,
  ]);
}

function retrieval(query: string) {
  const s = normalize(query);
  const words = tokens(s);
  const intent = semanticIntent(s);
  const skuIds = intent
    ? []
    : words
        .filter((t) => !/^\d+$/.test(t) || s === t || s.includes("sku " + t))
        .map((t) => "sku:" + t.toUpperCase());
  const explicit = words.filter((t) => /^sku[-_.\/]|^[a-z]+[-_.\/]?\d/.test(t));
  const months = words.filter((t) => /^\d{4}-\d\d$/.test(t));
  const calendar =
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?) (19\d\d|20\d\d)\b/.exec(
      s,
    );
  if (calendar) {
    const number =
      "jan feb mar apr may jun jul aug sep oct nov dec"
        .split(" ")
        .indexOf(calendar[1].slice(0, 3)) + 1;
    months.push(calendar[2] + "-" + String(number).padStart(2, "0"));
  }
  const count = Number(/\b(?:top|first|show|which) (\d+)\b/.exec(s)?.[1] || 3);
  const list = (prefix: string, start = 0) =>
    Array.from({ length: Math.min(count, 5) }, (_, k) => prefix + ":" + (k + start));
  let ids: string[] = [];
  if (months.length && !explicit.length) ids = months.map((m) => "month:" + m);
  else if (explicit.length || /\bsku\s+[a-z0-9]/.test(s)) ids = [];
  else if (intent === "vendor" || /whatsapp|vendor|supplier|negotia/.test(s)) ids = ["vendor"];
  else if (intent === "reprice3" || /repric|rais.*price|pricing/.test(s))
    ids = ["reprice", ...list("price", 1)];
  else if (
    intent === "cash" ||
    /trapped|cash|money|capital|dead|stuck|slow|tied|unsold|idle|blocked|stagnant/.test(s)
  )
    ids = ["cash", ...list("dead")];
  else if (/margin|erosion|leaks?|cost rose|profitability/.test(s))
    ids = ["margin", ...list("alert")];
  else if (/quick|wins?|actions?|priorit|recover/.test(s)) ids = list("win");
  else if (/top|best|leaders|highest/.test(s) && /sold|seller|sku|sales/.test(s)) ids = ["leaders"];
  else if (/month|trend|revenue|sales|profit|turnover/.test(s)) ids = ["recent"];
  else if (/report|ledger|summary|summari|overview|dataset/.test(s))
    ids = ["overview", "cash", "margin"];
  return {
    ids,
    skuIds,
    vector: embed(query),
    hasMonth: months.length > 0,
    allowNearest: !explicit.length && !months.length && !/\bsku\s+/.test(s),
  };
}
type Hit = Fact & { score: number };
function select(query: string, hits: Hit[]) {
  const { ids, skuIds, allowNearest, hasMonth } = retrieval(query);
  const rows = hits.map(({ source_id, content, citation }) => ({ source_id, content, citation }));
  const matches = rows.filter((r) => skuIds.includes(r.source_id));
  if (matches.length) {
    // The report has 90-day SKU totals and all-SKU monthly totals, not a
    // monthly breakdown per SKU. Do not conflate those grains.
    if (hasMonth || /\b(month|monthly|\d{4}-\d{2})\b/.test(normalize(query))) return [];
    return matches.slice(0, 5);
  }
  if (ids[0] === "recent") {
    const requested = /\b(?:last|past|recent) (\d+) months/.exec(normalize(query));
    const limit = requested
      ? Math.min(12, Number(requested[1]))
      : /\b(latest|most recent) month/.test(normalize(query))
        ? 1
        : 6;
    return rows
      .filter((r) => r.source_id.startsWith("month:"))
      .sort((a, b) => b.source_id.localeCompare(a.source_id))
      .slice(0, limit);
  }
  if (ids.length) return ids.flatMap((id) => rows.filter((r) => r.source_id === id));
  // For open-ended questions without an exact recipe, require strong domain
  // similarity. Never substitute a nearby SKU for a missing named one.
  return allowNearest ? rows.filter((_, i) => hits[i].score >= 0.67).slice(0, 3) : [];
}

export async function search(sql: Sql, scope: Scope, query: string): Promise<Fact[]> {
  const { vector, ids, skuIds } = retrieval(query);
  // A materialized tenant slice guarantees filtering precedes distance ranking.
  const { rows } = await sql.query(
    `WITH owned AS MATERIALIZED (
    SELECT c.source_id,c.content,c.citation,c.embedding
    FROM folio.document_chunks c
    JOIN folio.workspaces w ON w.user_id=c.user_id AND w.active_dataset_id=c.dataset_id
    WHERE c.user_id=$1 AND c.dataset_id=$2
  ) SELECT source_id,content,citation,1-(embedding <=> $3::vector) AS score FROM owned
    ORDER BY CASE WHEN source_id=ANY($4::text[]) THEN 0
      WHEN source_id=ANY($5::text[]) THEN 1
      WHEN $6::boolean AND source_id LIKE 'month:%' THEN 2 ELSE 3 END,
      CASE WHEN $6::boolean THEN source_id END DESC,
      embedding <=> $3::vector,source_id LIMIT 12`,
    [scope.userId, scope.datasetId, JSON.stringify(vector), skuIds, ids, ids[0] === "recent"],
  );
  return select(query, rows as Hit[]);
}

export function sampleSearch(docs: Chunk[], query: string) {
  const vector = embed(query);
  return select(
    query,
    docs
      .slice()
      .sort((a, b) => similarity(b.embedding, vector) - similarity(a.embedding, vector))
      .map(({ source_id, content, citation, embedding }) => ({
        source_id,
        content,
        citation,
        score: similarity(embedding, vector),
      })),
  );
}
