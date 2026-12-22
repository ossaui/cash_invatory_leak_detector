"use client";
import { useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import type { Item, Report } from "@/lib/leak-detector";
import { dateLabel, money, pct } from "@/lib/format";
import { Dialog } from "./Dialog";
function Status({ item: i }: { item: Item }) {
  return (
    <div className="statuses">
      {i.dead && <span className="status dead">{i.sales90 ? "Slow" : "Dead stock"}</span>}
      {i.alert && <span className="status alert">Margin leak</span>}
      {!i.alert && !i.dead && <span className="status ok">Clear</span>}
    </div>
  );
}
export function ItemDialog({ i, close }: { i: Item; close: () => void }) {
  return (
    <Dialog title={i.sku} close={close}>
      <Status item={i} />
      <p>Latest snapshot on {dateLabel(i.date)}</p>
      <dl>
        {Object.entries({
          "Units sold in 90 days": i.sales90,
          "Units remaining": i.remainingQty,
          "Unit cost": money(i.unitCost),
          "Selling price": money(i.sellingPrice),
          "Gross margin": pct(i.marginBps),
          "Cash tied up": money(i.cashTiedUp),
        }).map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {i.costRose && (
        <p>Cost rose from {money(i.previousCost!)} while the selling price held steady.</p>
      )}
      {i.belowFloor && (
        <p>
          {i.sellingPrice
            ? "The gross margin falls below the selected floor."
            : "Zero selling price. Margin is undefined."}
        </p>
      )}
      {i.dead ? (
        <p>
          {i.sales90
            ? "Pause reorders while this unit volume stays low."
            : "Consider clearing unsold stock. The cash figure is its value at cost."}
        </p>
      ) : (
        i.alert &&
        i.targetPrice > i.sellingPrice && (
          <p>
            Test {money(i.targetPrice)} per unit{" "}
            {i.raiseBps !== null && "(+" + pct(i.raiseBps) + ")"}. At the same 90-day volume and
            cost, the potential extra gross profit is {money(i.potential)}.
          </p>
        )
      )}
    </Dialog>
  );
}
export function Inventory({ report, open }: { report: Report; open: (i: Item) => void }) {
  const [filter, setFilter] = useState("All SKUs"),
    [query, setQuery] = useState(""),
    [page, setPage] = useState(0);
  const items = report.items.filter(
    (i) =>
      i.sku.includes(query.trim().toUpperCase()) &&
      (filter === "All SKUs" ||
        (filter === "Slow & dead"
          ? i.dead
          : filter === "Margin leaks"
            ? i.alert
            : !i.dead && !i.alert)),
  );
  return (
    <section className="panel tablePanel">
      <div className="between tableTitle">
        <h2>
          Inventory <span>{items.length}</span>
        </h2>
        <div className="row">
          <div className="search">
            <Search size={15} />
            <input
              aria-label="Search inventory"
              placeholder="Search SKU"
              value={query}
              onChange={(e) => {
                setPage(0);
                setQuery(e.target.value);
              }}
            />
          </div>
          <div className="select">
            <select
              aria-label="Filter inventory"
              value={filter}
              onChange={(e) => {
                setPage(0);
                setFilter(e.target.value);
              }}
            >
              {["All SKUs", "Slow & dead", "Margin leaks", "Clear"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <ChevronDown size={13} />
          </div>
        </div>
      </div>
      <div className="tableScroll">
        <table>
          <thead>
            <tr>
              {[
                "SKU",
                "Sold · 90d",
                "In stock",
                "Unit cost",
                "Price",
                "Margin",
                "Cash trapped",
                "Status",
                "",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.slice(page * 10, page * 10 + 10).map((i) => (
              <tr key={i.sku} onClick={() => open(i)}>
                <td>
                  <button onClick={() => open(i)}>{i.sku}</button>
                </td>
                <td>{i.sales90}</td>
                <td>{i.remainingQty}</td>
                <td>{money(i.unitCost)}</td>
                <td>{money(i.sellingPrice)}</td>
                <td>{pct(i.marginBps)}</td>
                <td>{money(i.cashTiedUp)}</td>
                <td>
                  <Status item={i} />
                </td>
                <td>
                  <ChevronRight size={15} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!items.length && <div className="empty">No SKUs match this search.</div>}
      {items.length > 10 && (
        <div className="pagination">
          {page * 10 + 1}–{Math.min(page * 10 + 10, items.length)} of {items.length}
          <button aria-label="Previous page" disabled={!page} onClick={() => setPage(page - 1)}>
            <ChevronLeft size={16} />
          </button>
          <button
            aria-label="Next page"
            disabled={(page + 1) * 10 >= items.length}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </section>
  );
}
