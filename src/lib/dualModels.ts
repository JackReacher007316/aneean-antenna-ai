// Server-only dual-model engine: GLM-5.3 Flash (Zhipu) + Kimi K3 (Moonshot) — clubbed (MoA fusion)
import { aiReply } from "./antenna";

export interface ModelKeys {
  glmKey?: string;
  kimiKey?: string;
  glmBaseUrl?: string; // https://open.bigmodel.cn/api/paas/v4 or https://api.z.ai/api/paas/v4
  kimiBaseUrl?: string; // https://api.moonshot.ai/v1 or https://api.moonshot.cn/v1
  glmModel?: string; // glm-5.3-flash
  kimiModel?: string; // kimi-k3
  googleKey?: string; // Google AI Studio API key
  googleModel?: string; // gemini-2.5-flash
}

export interface SingleModelResult {
  modelId: string;
  provider: "Zhipu AI" | "Moonshot AI" | "Google AI Studio";
  ok: boolean;
  text: string;
  latencyMs: number;
  tokens?: number;
  status?: "live" | "missing_key" | "error";
  error?: string;
  visionUsed?: boolean;
}

export interface ClubbedResult {
  fusion: string;
  fusionSource: "moa-llm" | "local-composer" | "single-model" | "builtin-engine";
  glm: SingleModelResult;
  kimi: SingleModelResult;
  google?: SingleModelResult;
  mode: "clubbed" | "glm-only" | "kimi-only" | "builtin";
  totalLatencyMs: number;
}

const GLM_DEFAULT_BASE = "https://open.bigmodel.cn/api/paas/v4";
const KIMI_DEFAULT_BASE = "https://api.moonshot.ai/v1";

export function resolveKeys(k: ModelKeys = {}) {
  const glmKey = (k.glmKey || process.env.ZHIPU_API_KEY || process.env.GLM_API_KEY || "").trim();
  const kimiKey = (k.kimiKey || process.env.MOONSHOT_API_KEY || process.env.KIMI_API_KEY || "").trim();
  const glmBaseUrl = (k.glmBaseUrl || process.env.GLM_BASE_URL || GLM_DEFAULT_BASE).replace(/\/+$/, "");
  const kimiBaseUrl = (k.kimiBaseUrl || process.env.KIMI_BASE_URL || KIMI_DEFAULT_BASE).replace(/\/+$/, "");
  const glmModel = (k.glmModel || process.env.GLM_MODEL || "glm-5.3-flash").trim();
  const kimiModel = (k.kimiModel || process.env.KIMI_MODEL || "kimi-k3").trim();
  const googleKey = (k.googleKey || process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY || "").trim();
  const googleModel = (k.googleModel || process.env.GEMINI_MODEL || "gemini-2.5-flash").trim();
  return { glmKey, kimiKey, glmBaseUrl, kimiBaseUrl, glmModel, kimiModel, googleKey, googleModel };
}

export function modelStatusEnv() {
  const r = resolveKeys({});
  return {
    glm: { configuredInEnv: Boolean(r.glmKey), model: r.glmModel, baseUrl: r.glmBaseUrl },
    kimi: { configuredInEnv: Boolean(r.kimiKey), model: r.kimiModel, baseUrl: r.kimiBaseUrl },
    google: { configuredInEnv: Boolean(r.googleKey), model: r.googleModel },
  };
}

interface CallOpts {
  model: string;
  provider: "Zhipu AI" | "Moonshot AI" | "Google AI Studio";
  key: string;
  baseUrl: string;
  system: string;
  user: string;
  imageDataUrl?: string;
  timeoutMs?: number;
  extraBody?: Record<string, unknown>;
}

async function chatCompletions(o: CallOpts): Promise<{ text: string; tokens?: number }> {
  const url = `${o.baseUrl}/chat/completions`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${o.key}`,
  };
  const body: Record<string, unknown> = {
    model: o.model,
    messages: [
      { role: "system", content: o.system },
      {
        role: "user",
        content: o.imageDataUrl
          ? [
              { type: "text", text: o.user },
              { type: "image_url", image_url: { url: o.imageDataUrl } },
            ]
          : o.user,
      },
    ],
    ...(o.extraBody || {}),
  };

  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(o.timeoutMs ?? 45000),
    cache: "no-store",
  });
  const raw = await res.text();
  let data: any = null;
  try { data = JSON.parse(raw); } catch {}
  if (!res.ok) {
    const msg = data?.error?.message || data?.msg || raw.slice(0, 260);
    const err: any = new Error(`HTTP ${res.status}: ${msg}`);
    err.httpStatus = res.status;
    throw err;
  }
  const content = data?.choices?.[0]?.message?.content;
  const text = Array.isArray(content)
    ? content.map((c: any) => c?.text || "").join("\n")
    : typeof content === "string" ? content : "";
  if (!text.trim()) throw new Error("Model returned an empty completion");
  return { text: text.trim(), tokens: data?.usage?.total_tokens };
}

export async function callGLM(k: ModelKeys, user: string, system: string, timeoutMs = 35000): Promise<SingleModelResult> {
  const r = resolveKeys(k);
  const t0 = Date.now();
  const base = { modelId: r.glmModel, provider: "Zhipu AI" as const };
  if (!r.glmKey) {
    return { ...base, ok: false, text: "", latencyMs: 0, status: "missing_key", error: "Add a Zhipu API key (GLM) or set ZHIPU_API_KEY in .env." };
  }
  const tryModels = [r.glmModel, "glm-4.7-flash", "glm-4.5-flash"].filter((m, i, a) => a.indexOf(m) === i);
  let lastErr = "";
  for (let i = 0; i < tryModels.length; i++) {
    const m = tryModels[i];
    try {
      const out = await chatCompletions({
        model: m, provider: "Zhipu AI", key: r.glmKey, baseUrl: r.glmBaseUrl,
        system, user, timeoutMs, extraBody: { temperature: 0.3, max_tokens: 1800 },
      });
      return { modelId: m, provider: "Zhipu AI", ok: true, text: out.text, latencyMs: Date.now() - t0, tokens: out.tokens, status: "live" };
    } catch (e: any) {
      lastErr = e?.name === "TimeoutError" ? "Timed out" : String(e?.message || e);
      const retryable = /model|not exist|not found|1211|1213|model_code|余额|insufficient/i.test(lastErr);
      if (!retryable || i === tryModels.length - 1) break;
    }
  }
  return { ...base, ok: false, text: "", latencyMs: Date.now() - t0, status: "error", error: lastErr };
}

export async function callKimi(k: ModelKeys, user: string, system: string, imageDataUrl?: string, timeoutMs = 60000): Promise<SingleModelResult> {
  const r = resolveKeys(k);
  const t0 = Date.now();
  const base = { modelId: r.kimiModel, provider: "Moonshot AI" as const };
  if (!r.kimiKey) {
    return { ...base, ok: false, text: "", latencyMs: 0, status: "missing_key", error: "Add a Moonshot API key (Kimi) or set MOONSHOT_API_KEY in .env." };
  }
  try {
    const out = await chatCompletions({
      model: r.kimiModel, provider: "Moonshot AI", key: r.kimiKey, baseUrl: r.kimiBaseUrl,
      system, user, imageDataUrl, timeoutMs,
      // Kimi K3 is a reasoning model: omit temperature/max_tokens, pass low reasoning_effort for snappy answers
      extraBody: { reasoning_effort: "low" },
    });
    return { modelId: r.kimiModel, provider: "Moonshot AI", ok: true, text: out.text, latencyMs: Date.now() - t0, tokens: out.tokens, status: "live", visionUsed: Boolean(imageDataUrl) };
  } catch (e: any) {
    let lastErr = e?.name === "TimeoutError" ? "Timed out" : String(e?.message || e);
    // Retry without reasoning_effort if endpoint/model variant rejects the field
    if (/reasoning_effort|parameter|temperature|max_tokens/i.test(lastErr) && !lastErr.includes("401")) {
      try {
        const out2 = await chatCompletions({
          model: r.kimiModel, provider: "Moonshot AI", key: r.kimiKey, baseUrl: r.kimiBaseUrl,
          system, user, imageDataUrl, timeoutMs,
        });
        return { modelId: r.kimiModel, provider: "Moonshot AI", ok: true, text: out2.text, latencyMs: Date.now() - t0, tokens: out2.tokens, status: "live", visionUsed: Boolean(imageDataUrl) };
      } catch (e2: any) {
        lastErr = String(e2?.message || e2);
      }
    }
    return { ...base, ok: false, text: "", latencyMs: Date.now() - t0, status: "error", error: lastErr };
  }
}

export async function pingBoth(k: ModelKeys, target?: "glm" | "kimi" | "google") {
  const tasks: Promise<SingleModelResult>[] = [];
  if (!target || target === "glm") tasks.push(callGLM(k, "Reply with exactly: GLM online.", "You are GLM-5.3 Flash inside Ram Antenna.", 25000));
  if (!target || target === "kimi") tasks.push(callKimi(k, "Reply with exactly: Kimi online.", "You are Kimi K3 inside Ram Antenna.", undefined, 40000));
  if (!target || target === "google") tasks.push(callGemini(k, "Reply with exactly: GEMINI_OK", "You are Gemini inside Ram Antenna.", 25000));
  const res = await Promise.all(tasks);
  return res;
}

const ANTENNA_SYS = "You are a senior RF/antenna engineer embedded in Ram Antenna. Give concrete, quantitative engineering answers with numbers in dB, dBi, GHz, mm and percentages. Be concise, structured with short bullet points or numbered steps, and never invent citations.";

export async function clubbedChat(opts: {
  message: string;
  context?: { freq?: number; type?: string; gain?: number; s11?: number };
  mode?: "clubbed" | "glm-only" | "kimi-only";
  keys: ModelKeys;
}): Promise<ClubbedResult> {
  const mode = opts.mode || "clubbed";
  const ctx = opts.context || {};
  const ctxLine = `Current antenna context: type=${ctx.type || "Patch"}, frequency=${ctx.freq ?? 2.4} GHz, gain=${ctx.gain ?? 7} dBi, S11=${ctx.s11 ?? -22} dB.`;

  const t0 = Date.now();
  const glmTask = mode === "kimi-only"
    ? Promise.resolve<SingleModelResult>({ modelId: "glm-5.3-flash", provider: "Zhipu AI", ok: false, text: "", latencyMs: 0, error: "Not selected in single-model mode." })
    : callGLM(opts.keys, `${ctxLine}\n\nEngineering focus: RF physics, S-parameters, matching networks and MATLAB/Anconda simulation steps.\nUser question: ${opts.message}`,
        `${ANTENNA_SYS}\nFocus on fast, rigorous RF calculations, impedance matching, S11/VSWR and MATLAB/CST guidance.`);

  const kimiTask = mode === "glm-only"
    ? Promise.resolve<SingleModelResult>({ modelId: "kimi-k3", provider: "Moonshot AI", ok: false, text: "", latencyMs: 0, error: "Not selected in single-model mode." })
    : callKimi(opts.keys, `${ctxLine}\n\nEngineering focus: antenna geometry, substrate/material trade-offs, radiation pattern & deep reasoning.\nUser question: ${opts.message}`,
        `${ANTENNA_SYS}\nFocus on deep physical reasoning, geometry trade-offs, directivity/gain/efficiency and design optimization.`);

  const googleTask = mode !== "clubbed" || !resolveKeys(opts.keys).googleKey
    ? Promise.resolve<SingleModelResult>({ modelId: resolveKeys(opts.keys).googleModel, provider: "Google AI Studio", ok: false, text: "", latencyMs: 0, error: "Gemini not selected or no Google AI Studio key." })
    : callGemini(opts.keys, `${ctxLine}\n\nEngineering focus: fast Google Gemini synthesis — check the numbers (gain, S11, bandwidth, dimensions), give a concise ranked action list for this design.\nUser question: ${opts.message}`,
        `${ANTENNA_SYS}\nYou are Gemini in Ram Antenna. Be fast, quantitative and practical; verify every number against the given context.`);

  const [glm, kimi, google] = await Promise.all([glmTask, kimiTask, googleTask]);

  // Single-model modes: return that model's answer directly
  if (mode === "glm-only" || mode === "kimi-only") {
    const chosen = mode === "glm-only" ? glm : kimi;
    const hasLive = chosen.ok;
    return {
      fusion: hasLive ? chosen.text : aiReply(opts.message, opts.context),
      fusionSource: hasLive ? "single-model" : "builtin-engine",
      glm, kimi, google, mode: hasLive ? mode : "builtin", totalLatencyMs: Date.now() - t0,
    };
  }

  // Clubbed mode: synthesize via MoA aggregator if any model ran live
  if (glm.ok || kimi.ok || google?.ok) {
    const aggregator = glm.ok
      ? await callGLM(opts.keys,
          `User question: ${opts.message}\nContext: ${ctxLine}\n\n[GLM specialist answer]:\n${glm.text}\n\n[Kimi K3 deep-reasoning answer]:\n${kimi.ok ? kimi.text : "Kimi key not provided — rely on GLM plus your own physics knowledge."}\n\n[Gemini (Google AI Studio) answer]:\n${google?.ok ? google.text : "Gemini key not provided — ignore this section."}\n\nMerge the answers above into ONE authoritative, non-repetitive antenna-engineering answer for the user. Keep the strongest quantitative numbers from all, resolve any contradictions using antenna physics, and keep it clean with concise bullets.`,
          `${ANTENNA_SYS}\nYou are the Ram Fusion Lead combining GLM-5.3 Flash and Kimi K3 into one expert answer.`, 30000)
      : null;
    if (aggregator && aggregator.ok) {
      return {
        fusion: aggregator.text, fusionSource: "moa-llm", glm, kimi, google, mode: "clubbed", totalLatencyMs: Date.now() - t0,
      };
    }
    // Deterministic composition if aggregator failed
    const parts: string[] = [];
    if (glm.ok) parts.push(`GLM-5.3 Flash analysis:\n${glm.text}`);
    if (kimi.ok) parts.push(`Kimi K3 deep analysis:\n${kimi.text}`);
    if (google?.ok) parts.push(`Gemini (Google AI Studio) analysis:\n${google.text}`);
    if ((glm.ok && kimi.ok) || google?.ok) parts.push(`Combined recommendation: apply the impedance/geometry changes above, then verify the resulting S11 and farfield pattern in MATLAB using the MATLAB Link tab.`);
    return { fusion: parts.join("\n\n"), fusionSource: "local-composer", glm, kimi, google, mode: "clubbed", totalLatencyMs: Date.now() - t0 };
  }

  // Neither model configured: never break — use the built-in RF physics engine
  return {
    fusion: aiReply(opts.message, opts.context),
    fusionSource: "builtin-engine", glm, kimi, google, mode: "builtin", totalLatencyMs: Date.now() - t0,
  };
}

/* ---------------- Google AI Studio (Gemini) ---------------- */
async function geminiGenerate(key: string, model: string, user: string, system: string, timeoutMs: number) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { temperature: 0.3, maxOutputTokens: 1800 },
      }),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    },
  );
  const raw = await res.text();
  let data: any = null;
  try { data = JSON.parse(raw); } catch {}
  if (!res.ok) {
    const msg = data?.error?.message || raw.slice(0, 260);
    const err: any = new Error(`HTTP ${res.status}: ${msg}`);
    err.httpStatus = res.status;
    throw err;
  }
  const parts = (data?.candidates?.[0]?.content?.parts || []) as { text?: string }[];
  const text = parts.map((p) => p.text || "").join("\n").trim();
  if (!text) throw new Error("Gemini returned an empty completion");
  return { text, tokens: data?.usageMetadata?.totalTokenCount as number | undefined };
}

export async function callGemini(k: ModelKeys, user: string, system: string, timeoutMs = 45000): Promise<SingleModelResult> {
  const r = resolveKeys(k);
  const t0 = Date.now();
  const base = { modelId: r.googleModel, provider: "Google AI Studio" as const };
  if (!r.googleKey) {
    return { ...base, ok: false, text: "", latencyMs: 0, status: "missing_key", error: "Add a Google AI Studio API key (Gemini) or set GOOGLE_API_KEY in .env." };
  }
  const tryModels = [r.googleModel, "gemini-2.5-flash"].filter((m, i, a) => a.indexOf(m) === i);
  let lastErr = "";
  for (let i = 0; i < tryModels.length; i++) {
    try {
      const out = await geminiGenerate(r.googleKey, tryModels[i], user, system, timeoutMs);
      return { modelId: tryModels[i], provider: "Google AI Studio", ok: true, text: out.text, latencyMs: Date.now() - t0, tokens: out.tokens, status: "live" };
    } catch (e: any) {
      lastErr = e?.name === "TimeoutError" ? "Timed out" : String(e?.message || e);
      const retryable = /404|not found|not supported|model/i.test(lastErr);
      if (!retryable || i === tryModels.length - 1) break;
    }
  }
  return { ...base, ok: false, text: "", latencyMs: Date.now() - t0, status: "error", error: lastErr };
}

export interface ModelVisionInsight {
  antennaType?: string;
  patchSpan?: string;
  groundSize?: string;
  substrate?: string;
  thicknessMm?: string;
  er?: string;
  feeding?: string;
  frequencyGhz?: number;
  mainLobeDirectivity?: number;
  beamwidthDeg?: number;
  sideLobeDb?: number;
  summary?: string;
  observations?: string[];
}

export async function clubbedVision(opts: {
  fileName: string;
  fileType: string;
  imageDataUrl?: string;
  baseSpecs: { parameter: string; value: string }[];
  baseRadiation: { parameter: string; value: string }[];
  keys: ModelKeys;
}): Promise<{ kimiVision?: ModelVisionInsight; kimiRaw?: SingleModelResult; glmInsight?: SingleModelResult; ranLive: boolean }> {
  const r = resolveKeys(opts.keys);
  const hasImage = Boolean(opts.imageDataUrl && opts.imageDataUrl.startsWith("data:image/"));
  const hasKimi = Boolean(r.kimiKey);
  const hasGlm = Boolean(r.glmKey);
  if (!hasImage && !hasKimi && !hasGlm) {
    return { ranLive: false };
  }

  const baseDump = JSON.stringify({ specs: opts.baseSpecs, radiation: opts.baseRadiation });
  const kimiPromise = hasKimi && hasImage
    ? callKimi(opts.keys,
        `Analyze this antenna photo or simulation screenshot (${opts.fileName}). Identify the antenna type, visible shape (patch/cross/horn/yagi/monopole/array), approximate dimensions or scaling, feeding method, ports, and any readable frequency or gain numbers. Also here are preliminary model estimates (you may correct them if the image contradicts them): ${baseDump}\n\nReturn ONLY valid JSON (no markdown fences) with keys: antennaType (string), patchSpan (string in mm like "68 x 68 mm²" or "" if unknown), groundSize (string like "90 x 90 mm²"), substrate (string), thicknessMm (string), er (string or number), feeding (string), frequencyGhz (number), mainLobeDirectivity (number dBi), beamwidthDeg (number), sideLobeDb (number dB, negative), summary (string, 2 sentences), observations (array of 4 short engineering observations). Use null for numeric fields you cannot determine from the image rather than guessing wildly.`,
        `You are Kimi K3, the vision + deep-reasoning specialist of Ram Antenna. Analyze antenna photos and CST/MATLAB screenshots carefully. Return only valid JSON.`,
        opts.imageDataUrl, 75000)
    : Promise.resolve<SingleModelResult>({
        modelId: r.kimiModel, provider: "Moonshot AI", ok: false, text: "", latencyMs: 0,
        status: hasKimi ? "error" : "missing_key",
        error: hasKimi ? "No image data provided for vision" : "Kimi key missing",
      });

  const glmPrompt = `You are GLM-5.3 Flash, the fast RF physics specialist in Ram Antenna. File: "${opts.fileName}" (${opts.fileType}).
Baseline estimates: ${baseDump}
Write a compact 6-bullet RF engineering review: operating band & application, S11/matching recommendation, substrate loss implication, gain/directivity vs beamwidth trade-off, polarization note, and one concrete MATLAB/CST verification tip. Be concise (under 150 words).`;

  const [kimiRes, glmRes] = await Promise.all([
    kimiPromise,
    hasGlm ? callGLM(opts.keys, glmPrompt, ANTENNA_SYS, 35000) : Promise.resolve<SingleModelResult>({ modelId: r.glmModel, provider: "Zhipu AI", ok: false, text: "", latencyMs: 0, status: "missing_key", error: "GLM key missing" }),
  ]);

  let vision: ModelVisionInsight | undefined;
  if (kimiRes.ok && kimiRes.text) {
    try {
      const cleaned = kimiRes.text.replace(/```json/gi, "").replace(/```/g, "").trim();
      const s = cleaned.indexOf("{"), e = cleaned.lastIndexOf("}");
      if (s >= 0 && e > s) vision = JSON.parse(cleaned.slice(s, e + 1));
    } catch {}
  }
  return {
    kimiVision: vision, kimiRaw: kimiRes, glmInsight: glmRes.ok ? glmRes : undefined,
    ranLive: Boolean(kimiRes.ok || glmRes.ok),
  };
}
