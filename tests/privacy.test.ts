import assert from "node:assert/strict";
import test from "node:test";
import { encrypt, decrypt } from "../src/lib/privacy";
import { identity } from "../src/lib/auth";
import { cacheKeys, remember, lookup, TTL, type Redis } from "../src/lib/chat-cache";
import { chunks, sampleSearch } from "../src/lib/rag";
import { sample } from "../src/lib/sample";
import { compose } from "../src/lib/analyst";
import { POST as chat } from "../src/app/api/chat/route";
import { POST as upload } from "../src/app/api/datasets/analyze/route";
process.env.PII_ENCRYPTION_KEY = "aa".repeat(32);
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.NEXTAUTH_URL;
const scope = { userId: "user1", datasetId: "v1" };
const q = "Where is my cash trapped?";
const docs = chunks(sample().report);
const facts = sampleSearch(docs, q);

test("admin identity requires the verified exact Google address", () => {
  const user = { sub: "01", email: "ambar0gurav@gmail.com", email_verified: true };
  assert.equal(identity(user)?.admin, true);
  assert.equal(identity({ ...user, email_verified: false }), null);
  assert.equal(identity({ ...user, email: user.email + ".demo" })?.admin, false);
});
test("AES-GCM binds ciphertext to a tenant and randomizes identical values", () => {
  const value = encrypt("a@test.invalid", "email:1");
  assert.notEqual(value, encrypt("a@test.invalid", "email:1"));
  assert.equal(decrypt(value, "email:1"), "a@test.invalid");
  assert.throws(() => decrypt(value, "email:2"));
});
test("Redis 24h exact and semantic hits, tenant/version separation and outage fallback", async () => {
  const values = new Map<string, string>();
  const redis: Redis = async (cmds) =>
    cmds.map((cmd) => {
      const [op, k, v, ex, t] = cmd;
      if (op === "GET") return values.get(String(k)) || null;
      assert.equal(ex, "EX");
      assert.equal(t, 86400);
      assert.equal(t, TTL);
      values.set(String(k), String(v));
      return "OK";
    });
  await remember(scope, q, facts, redis);
  assert.equal(values.size, 2);
  assert.ok(!JSON.stringify([...values]).includes("SKU-402"));
  assert.equal((await lookup(scope, " WHERE   is my CASH trapped ", redis))?.hit, "exact");
  assert.equal((await lookup(scope, "Where is my capital blocked?", redis))?.hit, "semantic");
  assert.equal(await lookup({ ...scope, userId: "user2" }, q, redis), null);
  assert.equal(await lookup({ ...scope, datasetId: "v2" }, q, redis), null);
  assert.equal(await lookup(scope, "Where is my cash trapped for SKU-402?", redis), null);
  assert.equal(cacheKeys(scope, "top 4 items to reprice").length, 1);
  assert.equal(
    await lookup(scope, q, async () => {
      throw Error();
    }),
    null,
  );
});
test("unknown SKU and unrelated questions abstain, quick prompts cite real data", () => {
  assert.equal(sampleSearch(docs, "How much cash for SKU-0009?").length, 0);
  assert.equal(sampleSearch(docs, "Write me a sonnet").length, 0);
  assert.match(facts[1].citation, /SKU-402/);
  assert.equal(sampleSearch(docs, "Top 3 items to reprice").length, 4);
  assert.match(
    sampleSearch(docs, "Draft a vendor negotiation WhatsApp message")[0].content,
    /best revised rate/,
  );
  assert.match(sampleSearch(docs, "sales 2026-07")[0].citation, /2026-07/);
  assert.match(sampleSearch(docs, "revenue in July 2026")[0].citation, /2026-07/);
  assert.equal(sampleSearch(docs, "SKU-402 in 2026-07").length, 0);
  assert.match(sampleSearch(docs, "SKU-826 price")[0].content, /Target selling price/);
  assert.equal(sampleSearch(docs, "turnover last 4 months").length, 4);
  assert.equal(sampleSearch(docs, "Show SKU-402 in July 2026").length, 0);
  assert.deepEqual(sampleSearch(docs, "Where are my funds locked?"), facts);
  assert.ok(sampleSearch(docs, "liquidity frozen").length > 0);
});
test("model stream emits only supported complete evidence and rejects invented numbers", async (t) => {
  process.env.ANALYST_API_URL = "https://test.invalid";
  process.env.ANALYST_API_KEY = "test";
  process.env.ANALYST_MODEL = "test";
  const delta = (content: string) =>
    "data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\n\n";
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        delta("Fabricated ₹999999.\n" + facts[1].content.slice(0, 3)) +
          delta(facts[1].content.slice(3) + "\n") +
          "data: [DONE]\n\n",
      ),
  );
  const out = await Array.fromAsync(compose(q, facts, new AbortController().signal));
  assert.equal(out[0].source_id, facts[1].source_id);
  assert.deepEqual(new Set(out), new Set(facts));
  assert.ok(!JSON.stringify(out).includes("Fabricated"));
});
test("unauthenticated private API requests fail and cross-site sample calls are blocked", async () => {
  const request = (origin: string, datasetId: string) =>
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { origin, host: "app.test" },
      body: JSON.stringify({ question: q, datasetId, userId: "user1" }),
    });
  assert.equal((await upload(request("http://app.test", "v1"))).status, 401);
  assert.equal((await chat(request("http://app.test", "v1"))).status, 401);
  assert.equal((await chat(request("http://another.test", "sample"))).status, 403);
  const res = await chat(request("http://app.test", "sample"));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-Analyst-Cache"), "sample");
  assert.match(await res.text(), /SKU-402/);
});
