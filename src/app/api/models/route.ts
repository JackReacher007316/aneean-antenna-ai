import { NextRequest, NextResponse } from "next/server";
import { callGLM, callKimi, clearKeyCookies, getKeys, saveKeyCookies, runClubbedChat } from "@/lib/models";

export const dynamic = "force-dynamic";

export async function GET() {
  const k = await getKeys();
  return NextResponse.json({
    glm: { hasKey: Boolean(k.glmKey), fromEnv: k.glmFromEnv, orKeyAvailable: Boolean(k.orKey) },
    kimi: { hasKey: Boolean(k.kimiKey), fromEnv: k.kimiFromEnv, orKeyAvailable: Boolean(k.orKey) },
    openrouter: { hasKey: Boolean(k.orKey) },
    liveReady: k.hasGlm || k.hasKimi,
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const { action } = body as { action?: string };

  if (action === "saveKeys") {
    const { glmKey, kimiKey, openrouterKey } = body as { glmKey?: string; kimiKey?: string; openrouterKey?: string };
    await saveKeyCookies(glmKey, kimiKey, openrouterKey);
    const k = await getKeys();
    return NextResponse.json({ ok: true, glmConnected: k.hasGlm, kimiConnected: k.hasKimi });
  }

  if (action === "clearKeys") {
    await clearKeyCookies();
    return NextResponse.json({ ok: true });
  }

  // Live connectivity check of provided or stored keys without saving wrong ones
  if (action === "verifyKey") {
    const which = body.which as string;
    const key = String(body.key || "").trim();
    try {
      if (which === "glm") {
        const prev = await getKeys();
        if (key && key !== prev.glmKey) await saveKeyCookies(key, undefined, undefined);
        const r = await callGLM({ system: "Reply with exactly: GLM_OK", prompt: "Ping test. Reply GLM_OK", maxTokens: 40 });
        return NextResponse.json({ ok: true, model: "glm-5.3-flash", latencyMs: r.latencyMs, sample: r.text.slice(0, 80), tokens: r.tokens, live: true });
      }
      if (which === "kimi") {
        const prev = await getKeys();
        if (key && key !== prev.kimiKey) await saveKeyCookies(undefined, key, undefined);
        const r = await callKimi({ system: "Reply with exactly: KIMI_OK", prompt: "Ping test. Reply KIMI_OK", maxTokens: 40 });
        return NextResponse.json({ ok: true, model: "kimi-k3", latencyMs: r.latencyMs, sample: r.text.slice(0, 80), tokens: r.tokens, live: true });
      }
      return NextResponse.json({ error: "Unknown model target" }, { status: 400 });
    } catch (e) {
      return NextResponse.json({ ok: false, live: false, error: e instanceof Error ? e.message : String(e) }, { status: 200 });
    }
  }

  if (action === "chat") {
    const { mode, message, context } = body as { mode: "club" | "glm" | "kimi"; message: string; context?: Record<string, unknown> };
    if (!message || !String(message).trim()) return NextResponse.json({ error: "message required" }, { status: 400 });
    const result = await runClubbedChat({
      mode: mode === "glm" || mode === "kimi" ? mode : "club",
      message: String(message).slice(0, 4000),
      context,
    });
    return NextResponse.json(result);
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
