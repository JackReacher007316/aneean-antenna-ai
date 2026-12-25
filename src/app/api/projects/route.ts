import { NextResponse } from "next/server";
import { db } from "@/db";
import { projects } from "@/db/schema";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const rows = await db.select().from(projects).orderBy(projects.id).limit(50);
    return NextResponse.json(rows);
  } catch {
    return NextResponse.json([]);
  }
}
