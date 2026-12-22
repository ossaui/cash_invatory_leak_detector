import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { encode } from "next-auth/jwt";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { vector } from "@electric-sql/pglite-pgvector";

// Run against an existing production build using an ephemeral local database
// and one-time test keys. No external credentials or Google network calls.
test(
  "production portal accepts an authenticated file, retrieves only active evidence and blocks another account",
  { timeout: 45000 },
  async () => {
    const db = await PGlite.create({ extensions: { vector } });
    const host = "127.0.0.1",
      port = 34167;
    const origin = `http://${host}:${port}`;
    const socket = new PGLiteSocketServer({ db, host, port: 54167 });
    await db.exec(await readFile("db/schema.sql", "utf8"));
    await db.exec(
      "INSERT INTO folio.workspaces(user_id,email_ciphertext) VALUES('one','x'),('two','y')",
    );
    await socket.start();
    const secret = randomBytes(32).toString("hex");
    const app = spawn(
      process.execPath,
      ["node_modules/next/dist/bin/next", "start", "-H", host, "-p", String(port)],
      {
        env: {
          ...process.env,
          NEXTAUTH_URL: origin,
          NEXTAUTH_SECRET: secret,
          GOOGLE_CLIENT_ID: "test",
          GOOGLE_CLIENT_SECRET: "test",
          DATABASE_URL: `postgres://postgres@127.0.0.1:54167/postgres`,
          PII_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
          UPSTASH_REDIS_REST_TOKEN: "",
          UPSTASH_REDIS_REST_URL: "",
          ANALYST_API_KEY: "",
          ENABLE_PAYMENTS: "true",
        },
        stdio: "inherit",
      },
    );
    try {
      for (let n = 0; n < 50; n++) {
        if (app.exitCode !== null) throw Error("Unable to start Next.js");
        if (
          await fetch(origin + "/sample.csv")
            .then((r) => r.ok)
            .catch(() => false)
        )
          break;
        await wait(200);
      }
      const user = async (sub: string) => ({
        origin,
        cookie:
          "next-auth.session-token=" + (await encode({ secret, token: { sub, admin: false } })),
      });
      const one = await user("one"),
        two = await user("two");
      const csv = await fetch(origin + "/sample.csv").then((r) => r.blob());
      async function upload() {
        const body = new FormData();
        body.append("file", csv, "ledger.csv");
        body.append("threshold", "15");
        const r = await fetch(origin + "/api/datasets/analyze", {
          method: "POST",
          body,
          headers: one,
        });
        assert.equal(r.status, 200);
        return (await r.json()).datasetId as string;
      }
      const ask = (headers: typeof one, datasetId: string) =>
        fetch(origin + "/api/chat", {
          method: "POST",
          headers,
          body: JSON.stringify({ datasetId, userId: "one", question: "Where is my cash trapped?" }),
        });
      const id = await upload();
      const res = await ask(one, id);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("X-Analyst-Cache"), "fresh");
      assert.match(await res.text(), /SKU-402/);
      assert.equal((await ask(two, id)).status, 409);
      assert.equal((await fetch(origin + "/admin", { headers: one })).status, 404);
      assert.match(
        await fetch(origin + "/pay", { headers: one }).then((r) => r.text()),
        /nn0242941-1@oksbi/,
      );
      const portal = await fetch(origin + "/portal", { headers: one });
      assert.match(await portal.text(), /Private workspace/);
      assert.notEqual(id, await upload());
      assert.equal((await ask(one, id)).status, 409);
    } finally {
      app.kill();
      await socket.stop();
      await db.close();
    }
  },
);
