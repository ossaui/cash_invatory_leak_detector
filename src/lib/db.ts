import { Pool } from "pg";
import type { Report } from "./leak-detector";
export type Scope = { userId: string; datasetId: string };
export interface Sql {
  query(text: string, params?: unknown[]): Promise<{ rows: Record<string, any>[] }>;
}
let pool: Pool | undefined;
export function database() {
  if (!process.env.DATABASE_URL) throw Error("Database unavailable");
  return (pool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 3,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 6000,
    allowExitOnIdle: true,
  }).on("error", () => {
    /* closed idle connection */
  }));
}
export async function transaction<T>(fn: (sql: Sql) => Promise<T>) {
  const client = await database().connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path TO folio, public, extensions");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}
export type Dataset = { datasetId: string; report: Report };
export async function activeReport(sql: Sql, userId: string): Promise<Dataset | null> {
  const { rows } = await sql.query(
    `SELECT d.dataset_id,d.summary FROM folio.workspaces w
    JOIN folio.datasets d ON d.user_id=w.user_id AND d.dataset_id=w.active_dataset_id
    WHERE w.user_id=$1 AND d.user_id=$1`,
    [userId],
  );
  return rows.length ? { datasetId: rows[0].dataset_id, report: rows[0].summary } : null;
}
// A single atomic update authorizes the exact active version before either cache is read.
export async function reserve(
  sql: Sql,
  userId: string,
  kind: "chat" | "upload",
  datasetId?: string,
) {
  const chat = kind === "chat";
  const counter = chat ? "chat_count" : "upload_count",
    window = chat ? "chat_window" : "upload_window";
  const expired = `(${window} IS NULL OR ${window} < now() - interval '1 minute')`;
  const { rows } = await sql.query(
    `UPDATE folio.workspaces
    SET ${counter}=CASE WHEN ${expired} THEN 1 ELSE ${counter}+1 END,
        ${window}=CASE WHEN ${expired} THEN now() ELSE ${window} END
    WHERE user_id=$1 ${chat ? "AND active_dataset_id=$2" : ""}
    RETURNING ${counter} AS usage`,
    chat ? [userId, datasetId] : [userId],
  );
  return !rows.length ? "inactive" : rows[0].usage > (chat ? 20 : 4) ? "limit" : "ok";
}
