"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, Database, ShieldCheck, Sparkles, Square } from "lucide-react";
import type { Fact } from "@/lib/rag";
import { Dialog } from "./Dialog";
const prompts = [
  "Where is my cash trapped?",
  "Top 3 items to reprice",
  "Draft a vendor negotiation WhatsApp message",
];
type Exchange = { question: string; status?: string; facts: Partial<Fact>[]; error?: string };
const labels: Record<string, string> = {
  sample: "Sample data",
  fresh: "Live report",
  exact: "Exact cache",
  semantic: "Semantic cache",
};
export default function RagAnalystDrawer({
  datasetId,
  close,
  external,
}: {
  datasetId: string;
  close: () => void;
  external: boolean;
}) {
  const [input, setInput] = useState(""),
    [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<Exchange[]>([]);
  const request = useRef<AbortController | null>(null),
    log = useRef<HTMLDivElement>(null);
  const sample = datasetId === "sample";
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages]);
  async function ask(q: string) {
    if (busy || !q.trim()) return;
    const question = q.trim();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setInput("");
    const message: Exchange = { question, facts: [] };
    const append = () => setMessages([...messages, { ...message, facts: [...message.facts] }]);
    append();
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, datasetId }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) throw Error((await res.json()).error || "Analyst unavailable.");
      message.status = res.headers.get("X-Analyst-Cache") || "fresh";
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines) {
          if (line.trim()) message.facts.push(JSON.parse(line));
        }
        append();
      }
    } catch (e) {
      message.error = controller.signal.aborted
        ? "Stopped."
        : e instanceof Error
          ? e.message
          : "Unable to connect.";
      append();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="AI Analyst" drawer close={close}>
      <div className="source">
        <Database size={14} />
        {sample ? "Sample ledger" : "Your active ledger"} ·{" "}
        {external && !sample ? "AI-assisted" : "Direct evidence"}
      </div>
      <div className="messages" ref={log} role="log" aria-live="polite">
        {!messages.length && (
          <div className="greeting">
            <Sparkles size={26} />
            <h3>
              Ask your <em>ledger</em>
            </h3>
            <p>
              Explore slow stock, pricing and monthly sales. Each finding links back to a figure
              from your report.
            </p>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className="exchange">
            <div className="question">{m.question}</div>
            <div className="answerHead">
              <Sparkles size={15} />
              Analyst {m.status && <span>{labels[m.status]}</span>}
            </div>
            {m.facts.map((f, j) => (
              <p key={j}>
                {f.content} {f.citation && <span className="citation">[{f.citation}]</span>}
              </p>
            ))}
            {m.error && <p className="error">{m.error}</p>}
            {i === messages.length - 1 && busy && (
              <div className="thinking">Checking the ledger…</div>
            )}
          </div>
        ))}
      </div>
      <div className="suggestions">
        {prompts.map((p) => (
          <button key={p} disabled={busy} onClick={() => ask(p)}>
            {p}
          </button>
        ))}
      </div>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
      >
        <input
          maxLength={500}
          placeholder="Ask about your inventory…"
          aria-label="Question"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        {busy ? (
          <button
            className="primary"
            key="stop"
            type="button"
            aria-label="Stop"
            onClick={() => request.current?.abort()}
          >
            <Square size={15} />
          </button>
        ) : (
          <button className="primary" type="submit" aria-label="Send" disabled={!input.trim()}>
            <ArrowUp size={18} />
          </button>
        )}
      </form>
      <div className="privacy">
        <ShieldCheck size={13} />
        {sample
          ? "Sample answers use fictional data only."
          : external
            ? "Questions and relevant facts are shared with the configured AI provider."
            : "Answers use your report only."}
      </div>
    </Dialog>
  );
}
