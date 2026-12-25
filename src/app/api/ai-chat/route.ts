import { NextRequest, NextResponse } from "next/server";
import { aiReply } from "@/lib/antenna";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const { message, context } = await req.json();
  const reply = aiReply(message || "", context);
  // Simulate AI latency + confidence
  const confidence = 0.88 + Math.random() * 0.11;
  return NextResponse.json({ reply, confidence: Number(confidence.toFixed(3)), model: "AntennaAI-v3 (12.4k CST runs)" });
}
