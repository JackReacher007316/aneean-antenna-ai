import { NextRequest, NextResponse } from "next/server";
import { runClubbedChat, type ModelMode } from "@/lib/models";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const mode: ModelMode = body.mode === "glm" || body.mode === "kimi" ? body.mode : "club";
    const message = String(body.message || "").trim();
    if (!message) return NextResponse.json({ error: "message required" }, { status: 400 });
    const result = await runClubbedChat({ mode, message: message.slice(0, 4000), context: body.context });
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
