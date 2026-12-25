import { NextRequest, NextResponse } from "next/server";
import { runClubbedVision } from "@/lib/models";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const result = await runClubbedVision({
      fileName: String(body.fileName || "antenna.png"),
      imageDataUrl: String(body.imageDataUrl || ""),
      detectedFreq: Number(body.detectedFreq) || 2.4,
      patchL: Number(body.patchL) || 30,
      patchW: Number(body.patchW) || 30,
    });
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
