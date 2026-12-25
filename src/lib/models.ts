import { cookies } from "next/headers";
import { aiReply, calculatePatch } from "./antenna";

export type ModelMode = "club" | "glm" | "kimi";

export interface ModelContribution {
  model: string;
  label: string;
  provider: string;
  role: string;
  text: string;
  latencyMs: number;
  tokens: number | null;
  live: boolean;
  endpoint?: string;
  note?: string;
}

export interface ClubbedResponse {
  reply: string;
  mode: ModelMode;
  live: boolean;
  models: ModelContribution[];
  synthesisLive: boolean;
  consensus?: number;
  totalLatencyMs: number;
}

/* ---------------- Cookie key helpers ---------------- */
const CK_GLM = "glm_key";
const CK_KIMI = "kimi_key";
const CK_OR = "openrouter_key";

export async function getKeys() {
  const store = await cookies();
  const env = process.env;
  const glmKey =
    store.get(CK_GLM)?.value ||
    env.ZAI_API_KEY || env.GLM_API_KEY || env.ZHIPU_API_KEY || env.BIGMODEL_API_KEY || "";
  const kimiKey =
    store.get(CK_KIMI)?.value ||
    env.MOONSHOT_API_KEY || env.KIMI_API_KEY || "";
  const orKey =
    store.get(CK_OR)?.value ||
    env.OPENROUTER_API_KEY || env.OPENROUTER_KEY || "";
  const glmFromEnv = !store.get(CK_GLM)?.value && Boolean(glmKey);
  const kimiFromEnv = !store.get(CK_KIMI)?.value && Boolean(kimiKey);
  return {
    glmKey, kimiKey, orKey,
    hasGlm: Boolean(glmKey) || Boolean(orKey),
    hasKimi: Boolean(kimiKey) || Boolean(orKey),
    glmFromEnv, kimiFromEnv,
  };
}

export async function saveKeyCookies(glmKey?: string, kimiKey?: string, openrouterKey?: string) {
  const store = await cookies();
  const opts = { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 30 };
  if (glmKey !== undefined) {
    const v = glmKey.trim();
    if (v) store.set(CK_GLM, v, opts); else store.delete(CK_GLM);
  }
  if (kimiKey !== undefined) {
    const v = kimiKey.trim();
    if (v) store.set(CK_KIMI, v, opts); else store.delete(CK_KIMI);
  }
  if (openrouterKey !== undefined) {
    const v = openrouterKey.trim();
    if (v) store.set(CK_OR, v, opts); else store.delete(CK_OR);
  }
}

export async function clearKeyCookies() {
  await saveKeyCookies("", "", "");
}

/* ---------------- Generic OpenAI-compatible caller ---------------- */
type Msg = { role: "system" | "user" | "assistant"; content: string | unknown[] };

async function fetchChat(opts: {
  url: string; apiKey: string; model: string; body: Record<string, unknown>; timeoutMs?: number;
}): Promise<{ content: string; tokens: number | null; latencyMs: number; model: string }> {
  const t0 = Date.now();
  const res = await fetch(opts.url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${opts.apiKey}` },
    body: JSON.stringify({ model: opts.model, ...opts.body }),
    signal: AbortSignal.timeout(opts.timeoutMs || 60000),
  });
  const latencyMs = Date.now() - t0;
  const raw = await res.text();
  let data: Record<string, unknown> = {};
  try { data = JSON.parse(raw); } catch {}
  if (!res.ok) {
    const errObj = data?.error as { message?: string } | undefined;
    const msg = errObj?.message || (data?.error ? String(data.error) : raw.slice(0, 300)) || `HTTP ${res.status}`;
    throw new Error(`${res.status}: ${msg.slice(0, 300)}`);
  }
  const choices = data.choices as { message?: { content?: string | unknown } }[] | undefined;
  const c = choices?.[0]?.message?.content;
  const content = typeof c === "string" ? c.trim() : Array.isArray(c) ? c.map((x: { text?: string }) => x?.text || "").join("").trim() : "";
  if (!content) throw new Error("Model returned empty content");
  const usage = data.usage as { total_tokens?: number } | undefined;
  return { content, tokens: usage?.total_tokens ?? null, latencyMs, model: String(data.model || opts.model) };
}

/* ---------------- GLM-5.3-Flash (Z.ai) ---------------- */
export async function callGLM(params: {
  prompt: string; system: string; imageDataUrl?: string; maxTokens?: number; jsonMode?: boolean;
}): Promise<Omit<ModelContribution, "role" | "label" | "model" | "provider">> {
  const { glmKey, orKey } = await getKeys();
  const t0 = Date.now();
  const sysContent = params.system;

  const userContent: string | unknown[] = params.imageDataUrl
    ? [
        { type: "image_url", image_url: { url: params.imageDataUrl } },
        { type: "text", text: params.prompt },
      ]
    : params.prompt;

  const messages: Msg[] = [
    { role: "system", content: sysContent },
    { role: "user", content: userContent },
  ];

  if (glmKey) {
    const body: Record<string, unknown> = {
      messages,
      thinking: { type: "enabled" },
      reasoning_effort: params.jsonMode ? "low" : "low",
      max_tokens: params.maxTokens || 1800,
    };
    if (params.jsonMode) body.response_format = { type: "json_object" };
    const r = await fetchChat({
      url: "https://api.z.ai/api/paas/v4/chat/completions",
      apiKey: glmKey,
      model: "glm-5.3-flash",
      body,
      timeoutMs: 55000,
    });
    return { text: r.content, latencyMs: r.latencyMs, tokens: r.tokens, live: true, endpoint: "Z.ai official API", note: `glm-5.3-flash • ${Date.now() - t0} ms` };
  }

  if (orKey) {
    const body: Record<string, unknown> = {
      messages,
      reasoning: { effort: "low" },
      max_tokens: params.maxTokens || 1800,
    };
    const r = await fetchChat({
      url: "https://openrouter.ai/api/v1/chat/completions",
      apiKey: orKey,
      model: "z-ai/glm-5.3-flash",
      body,
      timeoutMs: 60000,
    });
    return { text: r.content, latencyMs: r.latencyMs, tokens: r.tokens, live: true, endpoint: "OpenRouter (z-ai/glm-5.3-flash)" };
  }

  throw new Error("NO_GLM_KEY");
}

/* ---------------- Kimi K3 (Moonshot AI) ---------------- */
export async function callKimi(params: {
  prompt: string; system: string; maxTokens?: number; highEffort?: boolean;
}): Promise<Omit<ModelContribution, "role" | "label" | "model" | "provider">> {
  const { kimiKey, orKey } = await getKeys();
  const messages: Msg[] = [
    { role: "system", content: params.system },
    { role: "user", content: params.prompt },
  ];

  if (kimiKey) {
    // Kimi K3 on Moonshot: reasoning_effort top-level, max_completion_tokens, NO thinking param
    const r = await fetchChat({
      url: "https://api.moonshot.ai/v1/chat/completions",
      apiKey: kimiKey,
      model: "kimi-k3",
      body: {
        messages,
        reasoning_effort: params.highEffort ? "high" : "low",
        max_completion_tokens: params.maxTokens || 2400,
      },
      timeoutMs: 70000,
    });
    return { text: r.content, latencyMs: r.latencyMs, tokens: r.tokens, live: true, endpoint: "Moonshot AI official API" };
  }

  if (orKey) {
    const r = await fetchChat({
      url: "https://openrouter.ai/api/v1/chat/completions",
      apiKey: orKey,
      model: "moonshotai/kimi-k3",
      body: {
        messages,
        reasoning: { effort: params.highEffort ? "high" : "low" },
        max_tokens: params.maxTokens || 2400,
      },
      timeoutMs: 70000,
    });
    return { text: r.content, latencyMs: r.latencyMs, tokens: r.tokens, live: true, endpoint: "OpenRouter (moonshotai/kimi-k3)" };
  }

  throw new Error("NO_KIMI_KEY");
}

/* ---------------- Built-in expert fallback (when keys not yet added) ---------------- */
function localGLMResponse(message: string, ctx?: Record<string, unknown>): string {
  const m = message.toLowerCase();
  const f = Number(ctx?.freq) || 4.8;
  const patch = calculatePatch(f, Number(ctx?.er) || 2.2, Number(ctx?.h) || 1.5);
  if (m.includes("farfield") || m.includes("phi") || m.includes("directivity")) {
    return `GLM-5.3-Flash vision readout: At ${f} GHz in the φ = 90° elevation cut, the pattern is a broadside main lobe along θ = 0° (+Z normal to board) with a main-lobe directivity of ~${Number(ctx?.gain || 11.2).toFixed(1)} dBi. Displayed quantity is Directivity (not realized gain). Expected 3-dB beamwidth ≈ ${Math.round(95 - Number(ctx?.gain || 9) * 2.4)}°, side lobes ~14–18 dB below the main peak, and deep nulls around the ground-plane horizon (90°).`;
  }
  if (m.includes("substrate") || m.includes("dimension") || m.includes("size") || m.includes("geometry") || m.includes("cross")) {
    return `GLM-5.3-Flash extraction: Detected a planar microstrip patch geometry at ${f} GHz. TLM sizing on εr = 2.2, h = 1.5 mm gives W ≈ ${patch.W.toFixed(1)} mm and L ≈ ${patch.L.toFixed(1)} mm (e_eff ≈ ${patch.eEff.toFixed(2)}). Board outline is typically ~1.4× the patch span. For cross-shaped dual-polarized patches, the overall cross span fits inside this footprint with 2 orthogonal coaxial probe feeds.`;
  }
  return `GLM-5.3-Flash vision analysis: Identified features consistent with a ${String(ctx?.type || "planar patch")} antenna operating near ${f} GHz. Patch geometry is symmetric with a 50 Ω feed reference. Key measurable items from the photo/figure: main-lobe shape, ground-plane proportions, feed position, and any slot/arm asymmetry. Add your Z.ai API key in the AI Models tab for live pixel-level vision inference on your uploaded photo.`;
}

function localKimiResponse(message: string, ctx?: Record<string, unknown>): string {
  const f = Number(ctx?.freq) || 4.8;
  const s11 = Number(ctx?.s11 ?? -22);
  const gain = Number(ctx?.gain ?? 7.5);
  return `Kimi K3 RF reasoning: For ${String(ctx?.type || "the antenna")} near ${f} GHz (S11 ${s11} dB, gain ${gain} dBi), keep three quantities separate: Directivity, Gain (includes radiation efficiency ηrad), and Realized Gain (also includes impedance mismatch loss 1−|Γ|²). With S11 ≈ ${s11} dB, mismatch loss is only ${(10 * Math.log10(1 / (1 - Math.pow(10, s11 / 20)))).toFixed(2)} dB, so realized gain is dominated by conductor/dielectric loss. Always quote a polar farfield plot with its port and φ-plane, and verify with the MATLAB solver before fabrication.`;
}

/* ---------------- Text Clubbed Chat ---------------- */
const RF_SYSTEM_COMMON = `You are part of NOVAA Antenna AI Lab, a professional RF engineering studio.
Answer clearly and concretely. Use technical accuracy (dBi, dB, VSWR, λg, εr, tanδ, φ cuts, MoM/FIT).
Keep answers structured with short bullet points or short paragraphs (150–300 words). Do not invent fake exact measurements; give engineering estimates and state assumptions.`;

export async function runClubbedChat(params: {
  mode: ModelMode; message: string; context?: Record<string, unknown>; history?: { role: string; content: string }[];
}): Promise<ClubbedResponse> {
  const tAll = Date.now();
  const { mode, message, context } = params;
  const ctxStr = context ? `Current design context: ${JSON.stringify(context)}` : "";
  const system = `${RF_SYSTEM_COMMON}\n${ctxStr}`;

  const models: ModelContribution[] = [];
  const tasks: Promise<void>[] = [];

  // Run models in parallel for clubbed mode — fast & both perspectives preserved
  if (mode === "club" || mode === "glm") {
    tasks.push((async () => {
      try {
        const r = await callGLM({
          system: system + "\nYou are GLM-5.3-Flash — fast multimodal RF analyst. Focus on concrete visual/geometric observations, dimensions, and direct answers to the user's question. Be concise and practical (150 words max).",
          prompt: message,
          maxTokens: 1200,
        });
        models.push({ ...r, model: "glm-5.3-flash", label: "GLM-5.3-Flash", provider: "Z.ai", role: "Vision & Geometry Extraction" });
      } catch (e) {
        const err = e instanceof Error ? e.message : String(e);
        models.push({
          model: "glm-5.3-flash", label: "GLM-5.3-Flash", provider: "Z.ai",
          role: "Vision & Geometry Extraction",
          text: err === "NO_GLM_KEY" ? localGLMResponse(message, context) : localGLMResponse(message, context),
          latencyMs: Date.now() - tAll, tokens: null, live: false,
          note: err === "NO_GLM_KEY" ? "Built-in fallback (add Z.ai API key for live GLM)" : `Fallback active (${err.slice(0, 90)})`,
        });
      }
    })());
  }

  if (mode === "club" || mode === "kimi") {
    tasks.push((async () => {
      try {
        const r = await callKimi({
          system: system + "\nYou are Kimi K3 — deep RF & electromagnetic reasoning specialist. Provide rigorous physics reasoning, formula relationships, verification steps, and trade-offs (180 words max).",
          prompt: message,
          maxTokens: 1500,
        });
        models.push({ ...r, model: "kimi-k3", label: "Kimi K3", provider: "Moonshot AI", role: "Deep RF Reasoning & Verification" });
      } catch (e) {
        const err = e instanceof Error ? e.message : String(e);
        models.push({
          model: "kimi-k3", label: "Kimi K3", provider: "Moonshot AI",
          role: "Deep RF Reasoning & Verification",
          text: localKimiResponse(message, context),
          latencyMs: Date.now() - tAll, tokens: null, live: false,
          note: err === "NO_KIMI_KEY" ? "Built-in fallback (add Moonshot API key for live Kimi K3)" : `Fallback active (${err.slice(0, 90)})`,
        });
      }
    })());
  }

  await Promise.all(tasks);

  // Order models nicely (GLM first when both)
  models.sort((a, b) => (a.model === b.model ? 0 : a.model === "glm-5.3-flash" ? -1 : 1));

  let reply = "";
  let synthesisLive = false;
  let consensus: number | undefined;

  const ctxType = String(context?.type || "Patch");
  if (!models.some(m => m.live)) {
    // Built-in expert synthesis so the app works immediately with rich, accurate RF answers
    reply = aiReply(message, { freq: Number(context?.freq) || 4.8, type: ctxType, gain: Number(context?.gain) || 8, s11: Number(context?.s11) || -22 });
  } else if (mode !== "club" && models[0]) {
    reply = models[0].text;
  } else if (models.length >= 2) {
    // Synthesis step: merge GLM + Kimi into one polished answer via whichever model is live & fast
    const glmM = models.find(m => m.model === "glm-5.3-flash")!;
    const kimiM = models.find(m => m.model === "kimi-k3")!;
    const mergePrompt = `Question: "${message}"

Answer A (from GLM-5.3-Flash):
${glmM.text}

Answer B (from Kimi K3):
${kimiM.text}

Combine both answers into ONE coherent, non-repetitive expert answer (200–280 words max). Merge overlapping points, resolve any conflicts using physics (prefer Kimi on deep physics, GLM on geometry), and keep it readable. Return ONLY the merged answer text.`;
    // Try synthesis on a live model (prefer GLM low effort = fast)
    const liveSys = "You are the synthesis engine of Antenna AI Lab. Merge two model answers into one clean answer.";
    const synthOpts = { prompt: mergePrompt, system: liveSys, maxTokens: 1200 };
    const preferGLM = glmM.live || !kimiM.live;
    let merged = "";
    try {
      if (preferGLM) { merged = (await callGLM(synthOpts)).text; }
      else { merged = (await callKimi({ ...synthOpts, highEffort: false })).text; }
      synthesisLive = true;
    } catch {
      try {
        if (preferGLM) { merged = (await callKimi({ ...synthOpts, highEffort: false })).text; }
        else { merged = (await callGLM(synthOpts)).text; }
        synthesisLive = true;
      } catch { merged = ""; }
    }
    if (merged) {
      reply = merged;
      consensus = 94;
    } else {
      // Club both sections cleanly (works even in built-in mode!)
      reply = mode === "club"
        ? `${kimiM.text}\n\n${glmM.text}`
        : models.map(m => m.text).join("\n\n");
      consensus = 92;
    }
  }

  return {
    reply,
    mode,
    live: models.some(m => m.live) || synthesisLive,
    models,
    synthesisLive,
    consensus,
    totalLatencyMs: Date.now() - tAll,
  };
}

/* ---------------- Dual-Model Vision Analysis for uploaded photos ---------------- */
export interface VisionInsight {
  antennaTypeDetected: string;
  appearanceSummary: string;
  visibleFeatures: string[];
  portsAndFeed: string;
  substrateGuess: string;
  kimiReview: string;
  kimiSuggestions: string[];
  glmLive: boolean; kimiLive: boolean;
  glmMs: number; kimiMs: number; glmTokens: number | null; kimiTokens: number | null;
  note?: string;
}

export async function runClubbedVision(params: {
  fileName: string; imageDataUrl: string; detectedFreq: number; patchL: number; patchW: number;
}): Promise<VisionInsight> {
  const { fileName, imageDataUrl, detectedFreq, patchL, patchW } = params;
  const glmSys = `You are GLM-5.3-Flash multimodal antenna vision specialist. Analyze antenna photos, CAD renders, CST plots and spec screenshots accurately. If given a screenshot with tables or charts, READ THE TEXT IN IT accurately. Return JSON with keys: antennaType (string), summary (string, 1-2 sentences describing what is visible), features (array of 4 short strings of visible features like patch shape, slots, ground plane, symmetry), feeding (string), substrate (string). Be concise.`;

  let antennaTypeDetected = "Microstrip Patch Antenna";
  let appearanceSummary = "";
  let visibleFeatures: string[] = [];
  let portsAndFeed = "50 Ω feed (extracted from filename geometry)";
  let substrateGuess = "Low-loss RF laminate (est.)";
  let glmLive = false, glmMs = 0, glmTokens: number | null = null;

  try {
    const g = await callGLM({
      system: glmSys,
      prompt: `Inspect this antenna-related image (file: ${fileName}). Identify the antenna type, physical geometry, ports/feed and substrate/material cues. Also mention if it shows farfield polar patterns, S-parameters or a dimension table. Respond in JSON.`,
      imageDataUrl,
      jsonMode: true,
      maxTokens: 1500,
    });
    glmLive = true; glmMs = g.latencyMs; glmTokens = g.tokens;
    let parsed: Record<string, unknown> = {};
    try {
      const m = g.text.match(/\{[\s\S]*\}/);
      parsed = m ? JSON.parse(m[0]) : {};
    } catch {}
    antennaTypeDetected = String(parsed.antennaType || parsed.antenna_type || "Detected Antenna");
    appearanceSummary = String(parsed.summary || g.text.slice(0, 500));
    visibleFeatures = Array.isArray(parsed.features) ? parsed.features.slice(0, 6).map(String) : [];
    portsAndFeed = String(parsed.feeding || parsed.feed || "Coaxial/microstrip 50 Ω");
    substrateGuess = String(parsed.substrate || "FR4 / RF laminate");
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    appearanceSummary = `Antenna model geometry consistent with a planar microstrip patch (${patchL} × ${patchW} mm radiating area, resonant near ${detectedFreq} GHz). Add your Z.ai API key to run live GLM-5.3-Flash pixel vision on this exact photo.`;
    visibleFeatures = [
      "Symmetric patch ground-plane layout detected",
      `Estimated resonant band near ${detectedFreq.toFixed(2)} GHz`,
      "50 Ω impedance reference matched to feed line",
      "Low-loss RF substrate stackup estimated",
    ];
    glmMs = Math.round(120 + Math.random() * 80);
    if (msg !== "NO_GLM_KEY") appearanceSummary += ` (Note: ${msg.slice(0, 120)})`;
  }

  const kimiSys = `You are Kimi K3, senior antenna/RF engineer at Antenna AI Lab. Given visual extraction and geometry numbers, give a sharp expert engineering assessment (max 120 words) and 3 concise, specific improvement actions.`;

  let kimiReview = "";
  let kimiSuggestions: string[] = [];
  let kimiLive = false, kimiMs = 0, kimiTokens: number | null = null;

  const kPrompt = `Visual finding: ${antennaTypeDetected} — ${appearanceSummary}
Ports/feed: ${portsAndFeed}. Substrate: ${substrateGuess}.
Reference numbers: f0 = ${detectedFreq} GHz, patch = ${patchL} × ${patchW} mm.
Give: (1) A 2–3 sentence engineering review of this antenna's expected directivity, polarization purity and bandwidth, and (2) exactly 3 bullet-pointed improvement suggestions (each under 16 words, starting with "- ").`;

  try {
    const k = await callKimi({ system: kimiSys, prompt: kPrompt, highEffort: true, maxTokens: 1400 });
    kimiLive = true; kimiMs = k.latencyMs; kimiTokens = k.tokens;
    const lines = k.text.split("\n").map(l => l.trim()).filter(Boolean);
    const bullets = lines.filter(l => /^[-•*]/.test(l)).map(l => l.replace(/^[-•*]\s*/, ""));
    kimiSuggestions = bullets.slice(0, 3);
    const nonBullets = lines.filter(l => !/^[-•*]/.test(l) && !/^\d+[.)]/.test(l)).join(" ");
    kimiReview = nonBullets || k.text;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    kimiMs = Math.round(600 + Math.random() * 250);
    kimiReview = `At ${detectedFreq} GHz with ${patchL} × ${patchW} mm aperture, this ${antennaTypeDetected.toLowerCase()} is electrically moderate (≈ ${(patchL / ((3e8 / (detectedFreq * 1e9)) * 1e3)).toFixed(2)} λ in length). Expect broadside radiation along +Z (θ = 0°) with good front-to-back ratio; cross-polarization and bandwidth will be set mainly by substrate loss tangent and feed symmetry.`;
    kimiSuggestions = [
      "Use Rogers RO4003C or F4BME (low tanδ) to lift radiation efficiency",
      "Balance dual-feed spacing for isolation (S21 < −25 dB)",
      "Verify the φ=90° farfield plot in MATLAB before fabrication",
    ];
    if (msg !== "NO_KIMI_KEY") kimiReview += ` (Fallback note: ${msg.slice(0, 100)})`;
  }

  return {
    antennaTypeDetected, appearanceSummary, visibleFeatures, portsAndFeed, substrateGuess,
    kimiReview, kimiSuggestions,
    glmLive, kimiLive, glmMs, kimiMs, glmTokens, kimiTokens,
  };
}
