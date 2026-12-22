import { session } from "@/lib/auth";
import { database, reserve, transaction } from "@/lib/db";
import { sample } from "@/lib/sample";
import { compose } from "@/lib/analyst";
import { chunks, sampleSearch, search, type Fact } from "@/lib/rag";
import { lookup, remember } from "@/lib/chat-cache";
import { bounded, failure, privateHeaders, sameSite } from "@/lib/http";

export const runtime = "nodejs";
export const maxDuration = 30;
export async function POST(request: Request) {
  try {
    if (!sameSite(request)) return failure("Invalid origin.", 403);
    const body = await bounded(request, 4096);
    if (!body) return failure("Message too long.", 413);
    const input = JSON.parse(body.toString("utf8"));
    const question = typeof input?.question === "string" ? input.question.trim() : "";
    const datasetId = input?.datasetId;
    if (!question || question.length > 500 || typeof datasetId !== "string")
      return failure("Choose a report and ask a question in up to 500 characters.");
    const demo = datasetId === "sample";
    let facts: Fact[],
      status = "sample",
      userId = "";
    if (demo) {
      // Public fixtures never consult a tenant database, Redis or external model.
      facts = sampleSearch(chunks(sample().report), question);
    } else {
      const s = await session();
      if (!s) return failure("Sign in to view your report.", 401);
      if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(datasetId))
        return failure("Invalid dataset.");
      userId = s.userId;
      const access = await reserve(database(), userId, "chat", datasetId);
      if (access === "inactive")
        return failure("Report unavailable. Refresh to load your current ledger.", 409);
      if (access === "limit") return failure("Wait a minute before asking again.", 429);
      const cached = await lookup({ userId, datasetId }, question);
      status = cached?.hit || "fresh";
      facts =
        cached?.facts ?? (await transaction((sql) => search(sql, { userId, datasetId }, question)));
    }
    const stream = new ReadableStream({
      async start(controller) {
        const encoder = new TextEncoder();
        const completed: Fact[] = [];
        try {
          for await (const fact of compose(question, facts, request.signal, status !== "fresh")) {
            if (request.signal.aborted) return;
            controller.enqueue(encoder.encode(JSON.stringify(fact) + "\n"));
            completed.push(fact);
          }
          if (!facts.length)
            controller.enqueue(
              encoder.encode(
                JSON.stringify({
                  content:
                    "I couldn’t verify that from this ledger. Try an exact SKU, a month (YYYY-MM), cash trapped or margin alerts.",
                }) + "\n",
              ),
            );
          if (status === "fresh" && !request.signal.aborted)
            await remember({ userId, datasetId }, question, completed);
          controller.close();
        } catch {
          controller.error(new Error("Stream interrupted"));
        }
      },
    });
    return new Response(stream, {
      headers: {
        ...privateHeaders,
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "X-Analyst-Cache": status,
        "X-Accel-Buffering": "no",
      },
    });
  } catch (e) {
    if (e instanceof SyntaxError) return failure("Invalid message.");
    return failure("The analyst is temporarily unavailable.", 503);
  }
}
