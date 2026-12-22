import { Banknote, ChartNoAxesCombined, Zap } from "lucide-react";
import type { Report } from "@/lib/leak-detector";
import { money, pct } from "@/lib/format";

// Decorative wireframes, never used to imply historical KPI measurements.
function Sculpture({ index }: { index: number }) {
  return (
    <svg viewBox="0 0 160 140" aria-hidden="true" className="sculpture">
      <g fill="none" stroke="currentColor" strokeWidth=".77">
        {Array.from({ length: 30 }, (_, n) => {
          const t = n / 29;
          if (index === 0)
            return (
              <ellipse
                key={n}
                cx="82"
                cy={42 + t * 56}
                rx="48"
                ry="19"
                opacity={0.28 + t * 0.62}
                transform="rotate(-27 82 70)"
              />
            );
          if (index === 1)
            return (
              <ellipse
                key={n}
                cx="81"
                cy="70"
                rx="54"
                ry="21"
                opacity={0.42 + t * 0.38}
                transform={`rotate(${-65 + t * 140} 81 70)`}
              />
            );
          return (
            <rect
              key={n}
              x="46"
              y="35"
              width="70"
              height="70"
              rx="10"
              opacity={0.32 + t * 0.6}
              transform={`translate(${(t - 0.5) * 23} ${(0.5 - t) * 31}) rotate(${-38 + t * 75} 81 70)`}
            />
          );
        })}
      </g>
    </svg>
  );
}
export default function LeakScorecard({ report }: { report: Report }) {
  const cards = [
    {
      title: "Cash trapped",
      amount: money(report.cashTiedUp),
      text: `${report.deadCount} slow or inactive SKUs`,
      icon: Banknote,
    },
    {
      title: "Margin leaks",
      amount: report.marginLeaks,
      text: `${pct(report.thresholdBps)} floor or rising costs`,
      icon: ChartNoAxesCombined,
    },
    {
      title: "Quick wins",
      amount: report.actions.length,
      text: "Ranked recovery actions",
      icon: Zap,
    },
  ];
  return (
    <section className="metrics" aria-label="Inventory health">
      {cards.map(({ title, amount, text, icon: Icon }, k) => (
        <article className={"panel metric c" + k} key={title}>
          <div className="metricTitle">
            <Icon size={17} />
            {title}
          </div>
          <strong className={String(amount).length > 10 ? "smallAmount" : ""}>{amount}</strong>
          <div className="metricNote">{text}</div>
          <Sculpture index={k} />
        </article>
      ))}
    </section>
  );
}
