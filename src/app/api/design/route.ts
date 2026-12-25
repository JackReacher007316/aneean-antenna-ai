import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { projects } from "@/db/schema";
import { simulateDesign, type DesignInput } from "@/lib/antenna";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as DesignInput & { save?: boolean };
    const result = simulateDesign(body);

    if (body.save) {
      try {
        const db = getDb();
        if (db) await db.insert(projects).values({
          name: body.name || `${body.antennaType} ${body.frequencyGhz}GHz`,
          antennaType: body.antennaType,
          frequencyGhz: body.frequencyGhz,
          substrate: body.substrate,
          gainDbi: result.gain,
          efficiency: result.efficiency,
          s11Db: result.s11,
          vswr: result.vswr,
          bandwidthGhz: result.bandwidthGhz,
          params: body as unknown as Record<string, unknown>,
        });
      } catch {}
    }
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function GET() {
  try {
    const db = getDb();
    if (!db) return NextResponse.json([]);
    const rows = await db.select().from(projects).orderBy(projects.id).limit(30);
    return NextResponse.json(rows);
  } catch {
    return NextResponse.json([]);
  }
}
