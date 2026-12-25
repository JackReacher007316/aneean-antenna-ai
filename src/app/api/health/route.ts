import { getDb, isDbConfigured } from "@/db";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isDbConfigured()) {
    return Response.json({
      ok: false,
      db: "not_configured",
      detail: "DATABASE_URL not set — studio runs in simulation mode (Projects persistence disabled).",
      checkedAt: new Date().toISOString(),
    });
  }
  try {
    const db = getDb();
    if (!db) throw new Error("db unavailable");
    await db.execute(sql`select 1`);
    return Response.json({ ok: true, db: "connected", checkedAt: new Date().toISOString() });
  } catch (e) {
    return Response.json({
      ok: false,
      db: "unreachable",
      detail: String(e),
      checkedAt: new Date().toISOString(),
    });
  }
}
