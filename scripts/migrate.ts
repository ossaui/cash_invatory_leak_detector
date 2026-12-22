import { readFile } from "node:fs/promises";
import { database } from "../src/lib/db";
async function migrate() {
  const pool = database();
  try {
    await pool.query(await readFile("db/schema.sql", "utf8"));
  } finally {
    await pool.end();
  }
}
migrate().catch(() => {
  console.error("Migration failed. Check PostgreSQL connectivity and extension permissions.");
  process.exitCode = 1;
});
