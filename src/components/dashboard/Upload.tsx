"use client";
import { useState } from "react";
import { Download, FileSpreadsheet, UploadCloud } from "lucide-react";
import { signIn } from "next-auth/react";
import type { Dataset } from "@/lib/db";
import { Dialog } from "./Dialog";
export function Upload({
  ready,
  signedIn,
  close,
  complete,
}: {
  ready: boolean;
  signedIn: boolean;
  close: () => void;
  complete: (d: Dataset) => void;
}) {
  const [name, setName] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function send(form: HTMLFormElement) {
    if (!signedIn) {
      await signIn("google", { callbackUrl: "/portal?upload=1" });
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/datasets/analyze", {
        method: "POST",
        body: new FormData(form),
      });
      const data = await res.json();
      if (!res.ok) setError(data.error);
      else complete(data);
    } catch {
      setError("Couldn’t read the response. Reload to check your active ledger.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="Upload ledger"
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        className="upload"
        onSubmit={(e) => {
          e.preventDefault();
          void send(e.currentTarget);
        }}
      >
        <p>
          Use daily units sold and closing stock per SKU. Include 90 days of sales and a row for any
          unsold stock.
        </p>
        <a href="/sample.csv" download>
          <Download size={15} /> Download sample CSV
        </a>
        {signedIn ? (
          <>
            <label className="file">
              {name ? <FileSpreadsheet /> : <UploadCloud />}
              <b>{name || "Choose a ledger"}</b>
              CSV or single-sheet XLSX · 4 MB max
              <input
                type="file"
                name="file"
                required
                accept=".csv,.xlsx"
                onChange={(e) => setName(e.target.files?.[0]?.name || "")}
              />
            </label>
            <div className="fields">
              <label>
                Margin floor (%)
                <input
                  type="number"
                  min="0"
                  max="99.99"
                  name="threshold"
                  step=".01"
                  required
                  defaultValue="15"
                />
              </label>
              <label>
                As of (optional)
                <input type="date" name="asOf" />
              </label>
            </div>
            <p>
              By default the window ends on the last ledger date. A successful upload replaces your
              current report and starts a new chat.
            </p>
          </>
        ) : (
          <p>
            {ready
              ? "Sign in to analyze a private ledger."
              : "This preview uses sample data. Connect Google sign-in, encryption and PostgreSQL to enable private uploads."}
          </p>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button className="btn primary" disabled={busy || !ready}>
          {busy
            ? "Analyzing and indexing…"
            : signedIn
              ? "Analyze ledger"
              : ready
                ? "Continue with Google"
                : "Private upload unavailable"}
        </button>
      </form>
    </Dialog>
  );
}
