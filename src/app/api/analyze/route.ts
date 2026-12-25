import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { analyses } from "@/db/schema";
import { analyzeFileSimulation } from "@/lib/antenna";
import { analyzeAntennaImage } from "@/lib/matlabStyle";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { fileName, fileSize, fileType } = body as { fileName: string; fileSize: number; fileType: string };
    if (!fileName) return NextResponse.json({ error: "fileName required" }, { status: 400 });

    const result = analyzeFileSimulation(fileName, fileSize || 1024, fileType || "application/octet-stream");
    // CST / MATLAB style bundle: spec table + farfield + S-parameter figure data
    const cst = analyzeAntennaImage(fileName, fileSize || 1024, fileType || "application/octet-stream");

    try {
      const db = getDb();
      if (db) await db.insert(analyses).values({
        fileName,
        fileType: fileType || "unknown",
        fileSize: fileSize || 0,
        detectedFreqGhz: result.detectedFreq,
        gainDbi: result.gain,
        s11Db: result.s11,
        vswr: result.vswr,
        efficiency: result.efficiency,
        result: result as unknown as Record<string, unknown>,
      });
    } catch {}

    return NextResponse.json({ ...result, cst });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function GET() {
  try {
    const db = getDb();
    if (!db) return NextResponse.json([]);
    const rows = await db.select().from(analyses).orderBy(analyses.id).limit(20);
    return NextResponse.json(rows);
  } catch {
    return NextResponse.json([]);
  }
}
