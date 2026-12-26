import { NextRequest, NextResponse } from "next/server";
import { callGLM, callGemini, callKimi, clearKeyCookies, getKeys, saveKeyCookies, runClubbedChat } from "@/lib/models";

export const dynamic = "force-dynamic";

export async function GET() {
  const k = await getKeys();
  return NextResponse.json({
    glm: { hasKey: Boolean(k.glmKey), fromEnv: k.glmFromEnv, orKeyAvailable: Boolean(k.orKey) },
    kimi: { hasKey: Boolean(k.kimiKey), fromEnv: k.kimiFromEnv, orKeyAvailable: Boolean(k.orKey) },
    google: { hasKey: Boolean(k.googleKey), fromEnv: k.googleFromEnv, model: k.googleModel },
    openrouter: { hasKey: Boolean(k.orKey) },
    liveReady: k.hasGlm || k.hasKimi || k.hasGoogle,
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const { action } = body as { action?: string };

  if (action === "saveKeys") {
    const { glmKey, kimiKey, openrouterKey, googleKey } = body as { glmKey?: string; kimiKey?: string; openrouterKey?: string; googleKey?: string };
    await saveKeyCookies(glmKey, kimiKey, openrouterKey, googleKey);
    const k = await getKeys();
    return NextResponse.json({ ok: true, glmConnected: k.hasGlm, kimiConnected: k.hasKimi, googleConnected: k.hasGoogle });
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
      if (which === "google") {
        const prev = await getKeys();
        if (key && key !== prev.googleKey) await saveKeyCookies(undefined, undefined, undefined, key);
        const r = await callGemini({ system: "Reply with exactly: GEMINI_OK", prompt: "Ping test. Reply GEMINI_OK", maxTokens: 40 });
        return NextResponse.json({ ok: true, model: prev.googleModel, latencyMs: r.latencyMs, sample: r.text.slice(0, 80), tokens: r.tokens, live: true });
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
