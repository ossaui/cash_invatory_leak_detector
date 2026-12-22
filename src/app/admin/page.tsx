import { notFound } from "next/navigation";
import { session } from "@/lib/auth";
import { database } from "@/lib/db";
export const dynamic = "force-dynamic";
export default async function Admin() {
  const s = await session();
  if (s?.role !== "admin") notFound();
  const { rows } = await database().query(
    "SELECT count(*) AS users, count(active_dataset_id) AS reports FROM folio.workspaces",
  );
  return (
    <main className="standalone">
      <a href="/portal">← Portal</a>
      <h1>
        Workspace <em>admin</em>
      </h1>
      <p>
        {rows[0].users} accounts · {rows[0].reports} active reports
      </p>
      <p>Payment links {process.env.ENABLE_PAYMENTS === "true" ? "enabled" : "disabled"}</p>
    </main>
  );
}
