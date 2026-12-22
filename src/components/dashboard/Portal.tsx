"use client";
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Boxes,
  CalendarDays,
  ChevronRight,
  CircleHelp,
  Download,
  LayoutGrid,
  LogIn,
  LogOut,
  PackageOpen,
  Pause,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Upload,
  Wallet,
} from "lucide-react";
import { signIn, signOut } from "next-auth/react";
import type { Dataset } from "@/lib/db";
import type { Item } from "@/lib/leak-detector";
import { actions, dateLabel, instruction, money } from "@/lib/format";
import LeakScorecard from "./LeakScorecard";
import { Inventory, ItemDialog } from "./Inventory";
import { Trends } from "./Trends";
import RagAnalystDrawer from "./RagAnalystDrawer";
import { Upload as UploadDialog } from "./Upload";
import { Dialog } from "./Dialog";

const icons = { liquidate: PackageOpen, pause: Pause, reprice: TrendingUp, negotiate: Wallet };
type Props = {
  initial: Dataset;
  role?: "client" | "admin";
  ready: boolean;
  payments: boolean;
  external: boolean;
};
export default function Portal({ initial, role, ready, payments, external }: Props) {
  const [{ report, datasetId }, setDataset] = useState(initial);
  const [inventory, setInventory] = useState(false);
  const [modal, setModal] = useState<"upload" | "chat" | "help" | null>(null);
  const [selected, setSelected] = useState<Item | null>(null);
  const demo = datasetId === "sample";
  useEffect(() => {
    if (role && new URLSearchParams(location.search).has("upload")) {
      setModal("upload");
      history.replaceState(null, "", "/portal");
    }
  }, [role]);
  function close() {
    setModal(null);
  }
  return (
    <>
      <header>
        <div className="wrap headerInner">
          <a href="/portal" className="brand" aria-label="Folio home">
            <svg viewBox="0 0 32 30" width="31" height="30" aria-hidden>
              <path
                d="M0 9 17 1h15L15 9zm0 10 17-8h15l-17 8zm0 10 17-8h15l-17 8z"
                fill="currentColor"
              />
            </svg>
            Folio
          </a>
          <nav>
            {[
              ["Overview", LayoutGrid],
              ["Inventory", Boxes],
            ].map(([label, Icon], k) => (
              <button key={k} aria-pressed={inventory === !!k} onClick={() => setInventory(!!k)}>
                <Icon size={16} />
                {String(label)}
              </button>
            ))}
          </nav>
          <div className="account">
            {demo && (
              <button className="demo" onClick={() => setModal("upload")}>
                <i />
                Sample data
              </button>
            )}
            {role ? (
              <button className="sign" onClick={() => signOut({ callbackUrl: "/portal" })}>
                Sign out <LogOut size={15} />
              </button>
            ) : (
              <button
                className="sign"
                onClick={() =>
                  ready ? signIn("google", { callbackUrl: "/portal" }) : setModal("upload")
                }
              >
                Sign in <LogIn size={15} />
              </button>
            )}
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className="hero between">
          <div>
            <h1>
              {inventory ? (
                <>
                  Inventory <em>ledger</em>
                </>
              ) : (
                <>
                  Cashflow <em>overview</em>
                </>
              )}
            </h1>
            <div className="meta">
              <CalendarDays size={14} />
              As of {dateLabel(report.asOf)} <b>·</b> {report.items.length} SKUs <b>·</b> 90-day
              window
            </div>
          </div>
          <div className="row ctas">
            <button className="btn" onClick={() => setModal("upload")}>
              <Upload size={16} />
              Upload ledger
            </button>
            <button className="btn primary" onClick={() => setModal("chat")}>
              <Sparkles size={17} />
              Ask analyst
            </button>
          </div>
        </div>
        {!inventory && (
          <>
            <LeakScorecard report={report} />
            <div className="panels">
              <Trends months={report.months} key={datasetId} />
              <section className="panel plan">
                <div className="between">
                  <h2>Recovery plan</h2>
                  <button
                    className="iconBtn"
                    aria-label="How actions are ranked"
                    onClick={() => setModal("help")}
                  >
                    <CircleHelp size={16} />
                  </button>
                </div>
                {!report.actions.length && (
                  <p className="empty">No slow stock or margin alerts in this report.</p>
                )}
                {report.actions.map((a) => {
                  const item = report.items.find((i) => i.sku === a.sku)!;
                  const Icon = icons[a.type];
                  return (
                    <button
                      key={a.sku}
                      className={"action " + a.type}
                      onClick={() => setSelected(item)}
                      title={instruction(a, item)}
                    >
                      <span className="symbol">
                        <Icon size={17} />
                      </span>
                      <span className="actionText">
                        {actions[a.type]}
                        <small>{a.sku}</small>
                      </span>
                      <span className="amount">
                        {money(a.amount)}
                        <small>{item.dead ? "at cost" : "potential"}</small>
                      </span>
                      <ChevronRight size={15} />
                    </button>
                  );
                })}
              </section>
            </div>
          </>
        )}
        <Inventory key={datasetId} report={report} open={setSelected} />
        <footer className="between">
          <span>
            <ShieldCheck size={15} />
            {demo ? "Fictional sample ledger" : "Private workspace"}
          </span>
          <div className="row">
            {role === "admin" && (
              <a href="/admin">
                Admin <ArrowUpRight size={13} />
              </a>
            )}
            {role && payments && (
              <a href="/pay">
                Pay by UPI <ArrowUpRight size={13} />
              </a>
            )}
            <a href="/sample.csv" download>
              <Download size={14} />
              Sample CSV
            </a>
          </div>
        </footer>
      </main>
      {modal === "upload" && (
        <UploadDialog
          ready={ready}
          signedIn={!!role}
          close={close}
          complete={(d) => {
            setDataset(d);
            setInventory(false);
            close();
          }}
        />
      )}
      {modal === "chat" && (
        <RagAnalystDrawer datasetId={datasetId} close={close} external={external} />
      )}
      {modal === "help" && (
        <Dialog title="Recovery plan" close={close}>
          <p>
            The top five actions are ordered by rupee amount, with one action per SKU. Stock
            clearance takes priority over repricing the same item.
          </p>
          <p>
            <strong>At cost</strong> is the value of slow stock. Actual cash recovered depends on
            the clearance price.
          </p>
          <p>
            <strong>Potential</strong> estimates extra gross profit at the target price if volume
            and cost hold steady. Keep these two measures separate.
          </p>
        </Dialog>
      )}
      {selected && <ItemDialog i={selected} close={() => setSelected(null)} />}
    </>
  );
}
