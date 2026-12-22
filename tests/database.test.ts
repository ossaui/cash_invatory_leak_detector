import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { activeReport, reserve, type Sql } from "../src/lib/db";
import { chunks, saveReport, search } from "../src/lib/rag";
import { sample } from "../src/lib/sample";
import { analyze } from "../src/lib/leak-detector";

test("pgvector tenant isolation, upload rollback, atomic version change and per-account limits", async () => {
  const pg = new PGlite({ extensions: { vector } });
  try {
    const sql: Sql = {
      query: async (text, params) => pg.query<Record<string, unknown>>(text, params),
    };
    const schema = await readFile("db/schema.sql", "utf8");
    await pg.exec(schema);
    await pg.exec(schema);
    await pg.exec(
      "INSERT INTO folio.workspaces(user_id,email_ciphertext) VALUES('alice','a'), ('bob','b')",
    );
    const a = { userId: "alice", datasetId: randomUUID() },
      b = { userId: "bob", datasetId: randomUUID() };
    const r = sample().report;
    const other = analyze([
      {
        sku: "B-905",
        date: "2026-02-01",
        unitCost: 2000,
        sellingPrice: 3100,
        remainingQty: 25,
        unitsSold: 0,
      },
    ]);
    await saveReport(sql, a, r, chunks(r));
    await saveReport(sql, b, other, chunks(other));
    assert.equal((await activeReport(sql, a.userId))?.report.cashTiedUp, r.cashTiedUp);
    assert.match((await search(sql, a, "Where is my cash trapped?"))[1].citation, /SKU-402/);
    assert.equal((await search(sql, b, "show SKU-402")).length, 0);
    assert.deepEqual(await search(sql, { ...a, datasetId: b.datasetId }, "cash trapped"), []);
    assert.deepEqual(await search(sql, { ...b, datasetId: a.datasetId }, "sales trends"), []);
    assert.equal(await reserve(sql, a.userId, "chat", b.datasetId), "inactive");
    const updated = { ...a, datasetId: randomUUID() };
    await assert.rejects(
      pg.transaction(async (tx) => {
        await saveReport(
          { query: (q, p) => tx.query<Record<string, unknown>>(q, p) },
          updated,
          other,
          [{ ...chunks(other)[0], embedding: [1] }],
        );
      }),
    );
    assert.equal((await activeReport(sql, a.userId))?.datasetId, a.datasetId);
    await saveReport(sql, updated, other, chunks(other));
    assert.equal(await reserve(sql, a.userId, "chat", a.datasetId), "inactive");
    assert.deepEqual(await search(sql, a, "cash trapped"), []);
    assert.match((await search(sql, b, "cash trapped"))[1].citation, /B-905/);
    assert.match((await search(sql, updated, "B-905"))[0].citation, /B-905/);
    assert.equal(
      (
        await sql.query(
          "SELECT count(*)::integer AS n FROM folio.document_chunks WHERE user_id=$1 AND dataset_id=$2",
          [a.userId, a.datasetId],
        )
      ).rows[0].n,
      0,
    );
    for (let k = 0; k < 4; k++) assert.equal(await reserve(sql, a.userId, "upload"), "ok");
    assert.equal(await reserve(sql, a.userId, "upload"), "limit");
    assert.equal(await reserve(sql, b.userId, "upload"), "ok");
  } finally {
    await pg.close();
  }
});
