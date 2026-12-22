import { configured, session } from "@/lib/auth";
import { activeReport, database, type Dataset } from "@/lib/db";
import { sample } from "@/lib/sample";
import Portal from "@/components/dashboard/Portal";
export const dynamic = "force-dynamic";
export default async function Page() {
  const s = await session();
  let dataset: Dataset | null = null;
  if (s) {
    try {
      dataset = await activeReport(database(), s.userId);
    } catch {
      return (
        <main className="standalone">
          <h1>
            Report <em>unavailable</em>
          </h1>
          <p>We couldn’t open your workspace. Check the database connection and reload.</p>
          <a href="/portal">Retry</a>
        </main>
      );
    }
  }
  return (
    <Portal
      initial={dataset ?? sample()}
      ready={configured()}
      role={s?.role}
      payments={process.env.ENABLE_PAYMENTS === "true"}
      external={
        !!(process.env.ANALYST_API_KEY && process.env.ANALYST_API_URL && process.env.ANALYST_MODEL)
      }
    />
  );
}
