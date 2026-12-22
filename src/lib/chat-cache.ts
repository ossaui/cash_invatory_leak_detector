import { createHash } from "node:crypto";
import { normalize, semanticIntent, embed, similarity } from "./embedding";
import { encrypt, decrypt } from "./privacy";
import type { Scope } from "./db";
import type { Fact } from "./rag";

export const TTL = 86400;
type Command = (string | number)[];
export type Redis = (commands: Command[]) => Promise<(string | null)[]>;
const pipeline: Redis = async (commands) => {
  const url = process.env.UPSTASH_REDIS_REST_URL,
    token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url?.startsWith("https://") || !token) return [];
  const response = await fetch(url.replace(/\/$/, "") + "/pipeline", {
    method: "POST",
    cache: "no-store",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(1500),
  });
  if (!response.ok) return [];
  const replies = (await response.json()) as { result?: string }[];
  return replies.map((r) => r.result ?? null);
};
// A fresh dataset UUID is the version. Authorization checks the active UUID
// before lookup, so an older entry cannot be hit, even if a late stream writes it.
export function cacheKeys(scope: Scope, question: string) {
  const hash = (kind: string, text: string) =>
    "folio:v1:" +
    kind +
    ":" +
    createHash("sha256")
      .update(JSON.stringify([scope.userId, scope.datasetId, text]))
      .digest("hex");
  const intent = semanticIntent(question);
  return [hash("exact", normalize(question)), ...(intent ? [hash("semantic", intent)] : [])];
}
export async function lookup(scope: Scope, q: string, redis: Redis = pipeline) {
  try {
    const keys = cacheKeys(scope, q);
    const values = await redis(keys.map((k) => ["GET", k]));
    for (const [i, key] of keys.entries()) {
      const value = values[i];
      if (!value) continue;
      const entry = JSON.parse(decrypt(value, key)) as { facts: Fact[]; embedding: number[] };
      if (i === 1 && similarity(embed(q), entry.embedding) < 0.95) continue;
      return { facts: entry.facts, hit: i === 0 ? "exact" : "semantic" };
    }
  } catch {
    /* Redis outages and key rotations are cache misses. */
  }
  return null;
}
export async function remember(scope: Scope, q: string, facts: Fact[], redis: Redis = pipeline) {
  if (!facts.length) return;
  try {
    const value = JSON.stringify({ facts, embedding: embed(q) });
    await redis(cacheKeys(scope, q).map((k) => ["SET", k, encrypt(value, k), "EX", TTL]));
  } catch {
    /* The database remains authoritative. */
  }
}
