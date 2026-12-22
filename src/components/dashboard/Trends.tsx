"use client";
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { Month } from "@/lib/leak-detector";
import { money } from "@/lib/format";
function axis(paise: number) {
  const rupees = paise / 100;
  const [div, unit] =
    rupees >= 1e7
      ? [1e7, "Cr"]
      : rupees >= 100000
        ? [100000, "L"]
        : rupees >= 1000
          ? [1000, "K"]
          : [1, ""];
  return "₹" + Number((rupees / div).toFixed(2)) + unit;
}
function period(iso: string) {
  const d = new Date(iso + "-01");
  return d.toLocaleString("en-GB", { timeZone: "UTC", month: "short" });
}
export function Trends({ months }: { months: Month[] }) {
  const [range, setRange] = useState(12),
    [hover, setHover] = useState<number | null>(null);
  const last = months[months.length - 1].month;
  const start = new Date(last + "-01");
  start.setUTCMonth(start.getUTCMonth() - range + 1);
  const visible = months.filter((m) => m.month >= start.toISOString().slice(0, 7));
  const max = Math.max(100, ...visible.flatMap((m) => [m.sales, m.cost]));
  const step = Math.pow(10, Math.floor(Math.log10(max / 4)));
  const top = 4 * Math.ceil(max / 4 / step) * step;
  const x = (i: number) => (visible.length === 1 ? 50 : (i / (visible.length - 1)) * 100);
  const y = (amount: number) => 100 - (amount / top) * 100;
  function curve(field: "sales" | "cost") {
    return visible
      .map((m, i) => {
        if (!i) return `M${x(i)} ${y(m[field])}`;
        const d = (x(i) - x(i - 1)) * 0.42;
        return `C${x(i - 1) + d} ${y(visible[i - 1][field])}, ${x(i) - d} ${y(m[field])}, ${x(i)} ${y(m[field])}`;
      })
      .join(" ");
  }
  const current = hover ?? visible.length - 1;
  const point = visible[current] || visible[visible.length - 1];
  return (
    <section className="panel trend">
      <div className="between">
        <h2>Sales &amp; cost</h2>
        <div className="select">
          <select
            value={range}
            aria-label="Recent reported months"
            onChange={(e) => {
              setRange(Number(e.target.value));
              setHover(null);
            }}
          >
            {[3, 6, 12].map((r) => (
              <option value={r} key={r}>
                Last {r} months
              </option>
            ))}
          </select>
          <ChevronDown size={13} />
        </div>
      </div>
      <div className="legend">
        <span>Sales</span>
        <span>Cost of sales</span>
      </div>
      <div className="plot" onMouseLeave={() => setHover(null)}>
        {[0, 1, 2, 3, 4].map((n) => (
          <div key={n} className="gridline" style={{ bottom: n * 25 + "%" }}>
            <span>{axis((top * n) / 4)}</span>
          </div>
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="lines" aria-hidden="true">
          <defs>
            <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="var(--mint)" stopOpacity=".26" />
              <stop offset="1" stopColor="var(--mint)" stopOpacity=".005" />
            </linearGradient>
          </defs>
          <path
            d={curve("sales") + " L100 100 H0 Z"}
            fill={visible.length > 1 ? "url(#area)" : "none"}
          />
          <path
            d={curve("sales")}
            stroke="var(--mint)"
            vectorEffect="non-scaling-stroke"
            strokeWidth="2.3"
            fill="none"
          />
          <path
            d={curve("cost")}
            stroke="#9d9da6"
            vectorEffect="non-scaling-stroke"
            strokeWidth="1.65"
            strokeDasharray="5 5"
            fill="none"
          />
        </svg>
        <div className="cursor" style={{ left: x(current) + "%" }} data-visible={hover !== null}>
          <i style={{ top: y(point.sales) + "%" }} />
          <i style={{ top: y(point.cost) + "%" }} />
        </div>
        {visible.map((m, i) => (
          <button
            key={m.month}
            className="point"
            style={{ left: x(i) + "%", width: 100 / visible.length + "%" }}
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            onClick={() => setHover(i)}
            aria-label={m.month + " sales " + money(m.sales) + " cost " + money(m.cost)}
          >
            <span>{period(m.month)}</span>
          </button>
        ))}
        {hover !== null && (
          <div
            className={"tooltip" + (x(current) > 60 ? " left" : "")}
            style={{ left: x(current) + "%" }}
          >
            {point.month}
            <br />
            Sales {money(point.sales)}
            <br />
            Cost {money(point.cost)}
          </div>
        )}
      </div>
    </section>
  );
}
