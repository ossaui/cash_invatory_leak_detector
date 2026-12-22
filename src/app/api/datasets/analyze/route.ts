import { randomUUID } from "node:crypto";
import { session } from "@/lib/auth";
import { database, reserve, transaction } from "@/lib/db";
import { parseLedger, LIMIT, decimal } from "@/lib/ledger";
import { analyze, LedgerError } from "@/lib/leak-detector";
import { chunks, saveReport } from "@/lib/rag";
import { bounded, failure, privateHeaders, sameSite } from "@/lib/http";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const s = await session();
    if (!s) return failure("Sign in to upload a ledger.", 401);
    if (!sameSite(request)) return failure("Invalid origin.", 403);
    if ((await reserve(database(), s.userId, "upload")) !== "ok")
      return failure("Wait a minute before uploading again.", 429);
    const bytes = await bounded(request, LIMIT + 32000);
    if (!bytes) return failure("Choose a ledger up to 4 MB.", 413);
    const data = await new Response(new Uint8Array(bytes), {
      headers: { "content-type": request.headers.get("content-type") || "" },
    })
      .formData()
      .catch(() => null);
    const file = data?.get("file");
    if (!data || !(file instanceof File)) return failure("Choose a CSV or Excel file.");
    const threshold = decimal(String(data.get("threshold") ?? "15"));
    const rows = await parseLedger(
      Buffer.from(await file.arrayBuffer()),
      file.name.split(".").pop()!.toLowerCase(),
    );
    const report = analyze(rows, threshold, String(data.get("asOf") || ""));
    const datasetId = randomUUID(),
      docs = chunks(report);
    await transaction((sql) => saveReport(sql, { userId: s.userId, datasetId }, report, docs));
    return Response.json({ datasetId, report }, { headers: privateHeaders });
  } catch (e) {
    if (e instanceof LedgerError) return failure(e.message, 422);
    return failure(
      "Analysis could not be saved. Check the database connection and try again.",
      503,
    );
  }
}
