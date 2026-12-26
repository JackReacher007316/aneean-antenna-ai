import { NextRequest, NextResponse } from "next/server";
import { aiReply } from "@/lib/antenna";
import { callGemini, getKeys } from "@/lib/models";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const GEMINI_SYS =
  "You are a senior RF/antenna engineer embedded in Ram Antenna. Give concrete, quantitative engineering answers with numbers in dB, dBi, GHz, mm and percentages. Be concise, structured with short bullet points or numbered steps, and never invent citations.";

function num(v: unknown, dflt: number) {
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
}

function ctxLine(context: unknown): string {
  const c = (context && typeof context === "object" ? context : {}) as Record<string, unknown>;
  return `Current antenna context: type=${String(c.type || "Patch")}, frequency=${num(c.freq, 2.4)} GHz, substrate=${String(c.substrate || "F4BME220")} (er=${num(c.er, 2.2)}, h=${num(c.h, 1.5)} mm), gain=${num(c.gain, 7)} dBi, S11=${num(c.s11, -22)} dB, VSWR=${num(c.vswr, 1.2)}, bandwidth=${num(c.bw, 0.1)} GHz, efficiency=${Math.round(num(c.eff, 0.9) * 100)}%.`;
}

export async function GET() {
  const k = await getKeys();
  return NextResponse.json({
    configured: Boolean(k.googleKey),
    hasKey: Boolean(k.googleKey),
    model: k.googleModel,
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "chat");
  if (action === "status") {
    const k = await getKeys();
    return NextResponse.json({
      configured: Boolean(k.googleKey),
      hasKey: Boolean(k.googleKey),
      model: k.googleModel,
    });
  }
  const message = String(body.message || "").trim();
  if (!message) return NextResponse.json({ error: "message required" }, { status: 400 });
  const c = (body.context || {}) as Record<string, unknown>;
  const t0 = Date.now();
  try {
    const r = await callGemini({
      system: GEMINI_SYS,
      prompt: `${ctxLine(c)}\n\nUser question: ${message.slice(0, 4000)}`,
      maxTokens: 1800,
    });
    const k = await getKeys();
    return NextResponse.json({ reply: r.text, live: true, model: k.googleModel, latencyMs: r.latencyMs ?? Date.now() - t0 });
  } catch {
    // No key / provider error: never break the assistant — built-in RF engine answers.
    return NextResponse.json({
      reply: aiReply(message, {
        freq: num(c.freq, 2.4),
        type: String(c.type || "Patch"),
        gain: num(c.gain, 7),
        s11: num(c.s11, -22),
      }),
      live: false,
      latencyMs: Date.now() - t0,
    });
  }
}
