// Local domain embeddings. Synonymous financial terms share high-weight axes;
// lexical features retain exact SKUs and dates without sending data to an embedding API.
const concepts = [
  /\b(trapped|tied|blocked|locked|stuck|frozen|dead|idle|slow|unsold|clearance|stagnant)\b/,
  /\b(cash|money|capital|funds|liquidity|investment|inventory|stock)\b/,
  /\b(margin|margins|erosion|profitability|loss|leaks?|eroding|threshold|floor)\b/,
  /\b(reprice|repricing|prices?|pricing|increase|raise|markup)\b/,
  /\b(whatsapp|vendor|supplier|message|negotiation|negotiate|draft|discount)\b/,
  /\b(months?|monthly|trends?|revenue|trend|sales|turnover|profit)\b/,
  /\b(best|top|ranked|largest|leaders|highest|leading)\b/,
  /\b(costs?|costing|spend|expenses|cogs)\b/,
  /\b(actions?|recommendations?|wins?|priorities|opportunities|recover|first)\b/,
  /\b(ledger|overview|summary|summarize|dataset|report|total)\b/,
];
export const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[?!]+$/, "")
    .trim();
export const tokens = (s: string) => normalize(s).match(/[a-z0-9]+(?:[.\/_-][a-z0-9]+)*/g) || [];
export function embed(text: string) {
  const vector: number[] = Array(256).fill(0);
  const s = normalize(text);
  const intent = semanticIntent(s);
  if (intent) vector[{ cash: 10, reprice3: 11, vendor: 12 }[intent]] = 36;
  concepts.forEach((pattern, i) => {
    if (pattern.test(s)) vector[i] = 10;
  });
  for (const token of new Set(tokens(s))) {
    let hash = 0;
    for (const c of token) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) | 0;
    vector[16 + ((hash >>> 0) % 240)] += /\d/.test(token) ? 2 : 0.6;
  }
  if (!vector.some(Boolean)) vector[15] = 1;
  const norm = Math.hypot(...vector);
  return vector.map((n) => Number((n / norm).toFixed(6)));
}
export function similarity(a: number[], b: number[]) {
  return a.reduce((sum, n, i) => sum + n * b[i], 0);
}
// Only equivalent, unqualified requests may share a semantic entry. A date,
// quantity, SKU or other qualifier falls back to the exact cache.
export function semanticIntent(q: string) {
  const s = normalize(q);
  if (
    /^(?:where (?:is|are) (?:my |our |the )?(?:money|funds|cash|capital) (?:tied up|trapped|stuck|locked|blocked)|show (?:my |our |the )?(?:dead stock|trapped cash|idle inventory))$/.test(
      s,
    )
  )
    return "cash";
  if (
    /^(?:top (?:3|three) (?:items|skus|products) to reprice|which (?:3|three) (?:items|products|skus) should (?:i|we) reprice)$/.test(
      s,
    )
  )
    return "reprice3";
  if (/^(?:draft|write) a (?:vendor|supplier) negotiation whatsapp message$/.test(s))
    return "vendor";
  return null;
}
