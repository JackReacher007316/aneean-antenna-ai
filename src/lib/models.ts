import { cookies } from "next/headers";
import { runAiCore, type WorkspaceSnapshot } from "./aiCore";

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
    env.ZAI_API_KEY ||
    env.GLM_API_KEY ||
    env.ZHIPU_API_KEY ||
    env.BIGMODEL_API_KEY ||
    "";
  const kimiKey = store.get(CK_KIMI)?.value || env.MOONSHOT_API_KEY || env.KIMI_API_KEY || "";
  const orKey = store.get(CK_OR)?.value || env.OPENROUTER_API_KEY || env.OPENROUTER_KEY || "";
  const glmFromEnv = !store.get(CK_GLM)?.value && Boolean(glmKey);
  const kimiFromEnv = !store.get(CK_KIMI)?.value && Boolean(kimiKey);
  return {
    glmKey,
    kimiKey,
    orKey,
    hasGlm: Boolean(glmKey) || Boolean(orKey),
    hasKimi: Boolean(kimiKey) || Boolean(orKey),
    glmFromEnv,
    kimiFromEnv,
  };
}

export async function saveKeyCookies(glmKey?: string, kimiKey?: string, openrouterKey?: string) {
  const store = await cookies();
  const opts = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  };
  if (glmKey !== undefined) {
    const v = glmKey.trim();
    if (v) store.set(CK_GLM, v, opts);
    else store.delete(CK_GLM);
  }
  if (kimiKey !== undefined) {
    const v = kimiKey.trim();
    if (v) store.set(CK_KIMI, v, opts);
    else store.delete(CK_KIMI);
  }
  if (openrouterKey !== undefined) {
    const v = openrouterKey.trim();
    if (v) store.set(CK_OR, v, opts);
    else store.delete(CK_OR);
  }
}

export async function clearKeyCookies() {
  await saveKeyCookies("", "", "");
}

/* ---------------- Generic OpenAI-compatible caller ---------------- */
type Msg = { role: "system" | "user" | "assistant"; content: string | unknown[] };

async function fetchChat(opts: {
  url: string;
  apiKey: string;
  model: string;
  body: Record<string, unknown>;
  timeoutMs?: number;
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
  try {
    data = JSON.parse(raw);
  } catch {}
  if (!res.ok) {
    const errObj = data?.error as { message?: string } | undefined;
    const msg =
      errObj?.message || (data?.error ? String(data.error) : raw.slice(0, 300)) || `HTTP ${res.status}`;
    throw new Error(`${res.status}: ${msg.slice(0, 300)}`);
  }
  const choices = data.choices as { message?: { content?: string | unknown } }[] | undefined;
  const c = choices?.[0]?.message?.content;
  const content =
    typeof c === "string"
      ? c.trim()
      : Array.isArray(c)
        ? c
            .map((x: { text?: string }) => x?.text || "")
            .join("")
            .trim()
        : "";
  if (!content) throw new Error("Model returned empty content");
  const usage = data.usage as { total_tokens?: number } | undefined;
  return { content, tokens: usage?.total_tokens ?? null, latencyMs, model: String(data.model || opts.model) };
}

/* ---------------- GLM-5.3-Flash (Z.ai) ---------------- */
export async function callGLM(params: {
  prompt: string;
  system: string;
  imageDataUrl?: string;
  maxTokens?: number;
  jsonMode?: boolean;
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
    return {
      text: r.content,
      latencyMs: r.latencyMs,
      tokens: r.tokens,
      live: true,
      endpoint: "Z.ai official API",
      note: `glm-5.3-flash • ${Date.now() - t0} ms`,
    };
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
    return {
      text: r.content,
      latencyMs: r.latencyMs,
      tokens: r.tokens,
      live: true,
      endpoint: "OpenRouter (z-ai/glm-5.3-flash)",
    };
  }

  throw new Error("NO_GLM_KEY");
}

/* ---------------- Kimi K3 (Moonshot AI) ---------------- */
export async function callKimi(params: {
  prompt: string;
  system: string;
  maxTokens?: number;
  highEffort?: boolean;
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
    return {
      text: r.content,
      latencyMs: r.latencyMs,
      tokens: r.tokens,
      live: true,
      endpoint: "Moonshot AI official API",
    };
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
    return {
      text: r.content,
      latencyMs: r.latencyMs,
      tokens: r.tokens,
      live: true,
      endpoint: "OpenRouter (moonshotai/kimi-k3)",
    };
  }

  throw new Error("NO_KIMI_KEY");
}

/* ---------------- Text Clubbed Chat ---------------- */
const RF_SYSTEM_COMMON = `You are part of Novaa Antenna Studio, a professional RF engineering studio.
Answer clearly and concretely. Use technical accuracy (dBi, dB, VSWR, λg, εr, tanδ, φ cuts, MoM/FIT).
Keep answers structured with short bullet points or short paragraphs (150–300 words). Do not invent fake exact measurements; give engineering estimates and state assumptions.`;

export async function runClubbedChat(params: {
  mode: ModelMode;
  message: string;
  context?: Record<string, unknown>;
  history?: { role: string; content: string }[];
}): Promise<ClubbedResponse> {
  const tAll = Date.now();
  const { mode, message, context } = params;
  const ctxStr = context ? `Current design context: ${JSON.stringify(context)}` : "";
  const system = `${RF_SYSTEM_COMMON}\n${ctxStr}`;

  const models: ModelContribution[] = [];
  const tasks: Promise<void>[] = [];

  // Run models in parallel for clubbed mode — fast & both perspectives preserved
  if (mode === "club" || mode === "glm") {
    tasks.push(
      (async () => {
        try {
          const r = await callGLM({
            system:
              system +
              "\nYou are GLM-5.3-Flash — fast multimodal RF analyst. Focus on concrete visual/geometric observations, dimensions, and direct answers to the user's question. Be concise and practical (150 words max).",
            prompt: message,
            maxTokens: 1200,
          });
          models.push({
            ...r,
            model: "glm-5.3-flash",
            label: "GLM-5.3-Flash",
            provider: "Z.ai",
            role: "Vision & Geometry Extraction",
          });
        } catch (e) {
          const err = e instanceof Error ? e.message : String(e);
          models.push({
            model: "glm-5.3-flash",
            label: "GLM-5.3-Flash",
            provider: "Z.ai",
            role: "Vision & Geometry Extraction",
            text: "",
            latencyMs: Date.now() - tAll,
            tokens: null,
            live: false,
            note:
              err === "NO_GLM_KEY"
                ? "Built-in fallback (add Z.ai API key for live GLM)"
                : `Fallback active (${err.slice(0, 90)})`,
          });
        }
      })(),
    );
  }

  if (mode === "club" || mode === "kimi") {
    tasks.push(
      (async () => {
        try {
          const r = await callKimi({
            system:
              system +
              "\nYou are Kimi K3 — deep RF & electromagnetic reasoning specialist. Provide rigorous physics reasoning, formula relationships, verification steps, and trade-offs (180 words max).",
            prompt: message,
            maxTokens: 1500,
          });
          models.push({
            ...r,
            model: "kimi-k3",
            label: "Kimi K3",
            provider: "Moonshot AI",
            role: "Deep RF Reasoning & Verification",
          });
        } catch (e) {
          const err = e instanceof Error ? e.message : String(e);
          models.push({
            model: "kimi-k3",
            label: "Kimi K3",
            provider: "Moonshot AI",
            role: "Deep RF Reasoning & Verification",
            text: "",
            latencyMs: Date.now() - tAll,
            tokens: null,
            live: false,
            note:
              err === "NO_KIMI_KEY"
                ? "Built-in fallback (add Moonshot API key for live Kimi K3)"
                : `Fallback active (${err.slice(0, 90)})`,
          });
        }
      })(),
    );
  }

  await Promise.all(tasks);

  // Order models nicely (GLM first when both)
  models.sort((a, b) => (a.model === b.model ? 0 : a.model === "glm-5.3-flash" ? -1 : 1));

  let reply = "";
  let synthesisLive = false;
  const responses = models.filter((m) => m.live);

  if (!responses.length) {
    // Built-in expert synthesis so the app works immediately with rich, accurate RF answers
    reply = runAiCore(message, { simulation: context as WorkspaceSnapshot["simulation"] }).reply;
  } else if (responses.length === 1) {
    reply = responses[0].text;
  } else {
    // Synthesis step: merge GLM + Kimi into one polished answer via whichever model is live & fast
    const glmM = models.find((m) => m.model === "glm-5.3-flash")!;
    const kimiM = models.find((m) => m.model === "kimi-k3")!;
    const mergePrompt = `Question: "${message}"

Answer A (from GLM-5.3-Flash):
${glmM.text}

Answer B (from Kimi K3):
${kimiM.text}

Combine both answers into ONE coherent, non-repetitive expert answer (200–280 words max). Merge overlapping points, resolve any conflicts using physics (prefer Kimi on deep physics, GLM on geometry), and keep it readable. Return ONLY the merged answer text.`;
    // Try synthesis on a live model (prefer GLM low effort = fast)
    const liveSys =
      "You are the synthesis engine of Novaa Antenna Studio. Merge two model answers into one clean answer.";
    const synthOpts = { prompt: mergePrompt, system: liveSys, maxTokens: 1200 };
    const preferGLM = glmM.live || !kimiM.live;
    let merged = "";
    try {
      if (preferGLM) {
        merged = (await callGLM(synthOpts)).text;
      } else {
        merged = (await callKimi({ ...synthOpts, highEffort: false })).text;
      }
      synthesisLive = true;
    } catch {
      try {
        if (preferGLM) {
          merged = (await callKimi({ ...synthOpts, highEffort: false })).text;
        } else {
          merged = (await callGLM(synthOpts)).text;
        }
        synthesisLive = true;
      } catch {
        merged = "";
      }
    }
    if (merged) {
      reply = merged;
    } else {
      // Club both sections cleanly (works even in built-in mode!)
      reply = mode === "club" ? `${kimiM.text}\n\n${glmM.text}` : models.map((m) => m.text).join("\n\n");
    }
  }

  return {
    reply,
    mode,
    live: models.some((m) => m.live) || synthesisLive,
    models,
    synthesisLive,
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
  glmLive: boolean;
  kimiLive: boolean;
  glmMs: number;
  kimiMs: number;
  glmTokens: number | null;
  kimiTokens: number | null;
  note?: string;
}

export async function runClubbedVision(params: {
  fileName: string;
  imageDataUrl: string;
  detectedFreq: number;
  patchL: number;
  patchW: number;
}): Promise<VisionInsight> {
  const { fileName, imageDataUrl, detectedFreq, patchL, patchW } = params;
  const glmSys = `You are GLM-5.3-Flash multimodal antenna vision specialist. Analyze antenna photos, CAD renders, CST plots and spec screenshots accurately. If given a screenshot with tables or charts, READ THE TEXT IN IT accurately. Return JSON with keys: antennaType (string), summary (string, 1-2 sentences describing what is visible), features (array of 4 short strings of visible features like patch shape, slots, ground plane, symmetry), feeding (string), substrate (string). Do not infer measurements from pixel dimensions. Say "Not visible" if the evidence is missing. Be concise.`;

  let antennaTypeDetected = "Not identified";
  let appearanceSummary = "";
  let visibleFeatures: string[] = [];
  let portsAndFeed = "Not visible";
  let substrateGuess = "Not visible";
  let glmLive = false,
    glmMs = 0,
    glmTokens: number | null = null;

  try {
    const g = await callGLM({
      system: glmSys,
      prompt: `Inspect this antenna-related image (file: ${fileName}). Identify the antenna type, physical geometry, ports/feed and substrate/material cues. Also mention if it shows farfield polar patterns, S-parameters or a dimension table. Respond in JSON.`,
      imageDataUrl,
      jsonMode: true,
      maxTokens: 1500,
    });
    glmLive = true;
    glmMs = g.latencyMs;
    glmTokens = g.tokens;
    let parsed: Record<string, unknown> = {};
    try {
      const m = g.text.match(/\{[\s\S]*\}/);
      parsed = m ? JSON.parse(m[0]) : {};
    } catch {}
    antennaTypeDetected = String(parsed.antennaType || parsed.antenna_type || "Detected Antenna");
    appearanceSummary = String(parsed.summary || g.text.slice(0, 500));
    visibleFeatures = Array.isArray(parsed.features) ? parsed.features.slice(0, 6).map(String) : [];
    portsAndFeed = String(parsed.feeding || parsed.feed || "Not visible");
    substrateGuess = String(parsed.substrate || "Not visible");
  } catch {
    return {
      antennaTypeDetected,
      appearanceSummary: "Image review is not available. Check your GLM or OpenRouter access.",
      visibleFeatures,
      portsAndFeed,
      substrateGuess,
      kimiReview: "",
      kimiSuggestions: [],
      glmLive: false,
      kimiLive: false,
      glmMs: 0,
      kimiMs: 0,
      glmTokens: null,
      kimiTokens: null,
    };
  }

  const kimiSys = `You are Kimi K3, senior antenna/RF engineer at Novaa Antenna Studio. Given visual extraction and geometry numbers, give a sharp expert engineering assessment (max 120 words) and 3 concise, specific improvement actions.`;

  let kimiReview = "";
  let kimiSuggestions: string[] = [];
  let kimiLive = false,
    kimiMs = 0,
    kimiTokens: number | null = null;

  const kPrompt = `Visual finding: ${antennaTypeDetected} — ${appearanceSummary}
Ports/feed: ${portsAndFeed}. Substrate: ${substrateGuess}.
These are separate preview assumptions, not measurements: f0 = ${detectedFreq} GHz, patch = ${patchL} × ${patchW} mm.
Give: (1) A 2–3 sentence engineering review of this antenna's expected directivity, polarization purity and bandwidth, and (2) exactly 3 bullet-pointed improvement suggestions (each under 16 words, starting with "- ").`;

  try {
    const k = await callKimi({ system: kimiSys, prompt: kPrompt, highEffort: true, maxTokens: 1400 });
    kimiLive = true;
    kimiMs = k.latencyMs;
    kimiTokens = k.tokens;
    const lines = k.text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    const bullets = lines.filter((l) => /^[-•*]/.test(l)).map((l) => l.replace(/^[-•*]\s*/, ""));
    kimiSuggestions = bullets.slice(0, 3);
    const nonBullets = lines.filter((l) => !/^[-•*]/.test(l) && !/^\d+[.)]/.test(l)).join(" ");
    kimiReview = nonBullets || k.text;
  } catch {
    kimiReview = "Kimi is unavailable. Only the image review is shown.";
  }

  return {
    antennaTypeDetected,
    appearanceSummary,
    visibleFeatures,
    portsAndFeed,
    substrateGuess,
    kimiReview,
    kimiSuggestions,
    glmLive,
    kimiLive,
    glmMs,
    kimiMs,
    glmTokens,
    kimiTokens,
  };
}
