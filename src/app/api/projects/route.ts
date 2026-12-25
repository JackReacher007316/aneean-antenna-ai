import { db } from "@/db";
import { projects } from "@/db/schema";
import { desc } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const rows = await db.select().from(projects).orderBy(desc(projects.id));
    return Response.json(rows);
  } catch {
    return Response.json({ error: "Unable to load saved projects. Please try refreshing." }, { status: 503 });
  }
}
