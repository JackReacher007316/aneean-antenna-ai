/**
 * Static-host API shim.
 *
 * The Next.js server exposes /api/* routes that are thin wrappers around the
 * pure physics/AI libraries in src/lib. A static host has no server, so when
 * the app is built with NEXT_PUBLIC_STATIC_EXPORT=1 this shim intercepts
 * same-origin /api/* fetches in the browser and answers them with the exact
 * same shapes — computed by the very same library functions. In normal
 * (server) builds this module is never installed and changes nothing.
 *
 * Differences in static mode (by design):
 * - Saved projects/analyses persist in browser localStorage, not PostgreSQL.
 * - GLM/Kimi live calls go browser -> provider APIs directly using the
 *   keys the user entered in the UI (nothing is proxied).
 */
import {
  aiReply,
  simulateDesign,
  type DesignInput,
} from "./antenna";
import {
  callGemini,
  callGLM,
  callKimi,
  clubbedChat,
  pingBoth,
  resolveKeys,
  type ModelKeys,
} from "./dualModels";
import { organizeWorkspace, runAiCore, type WorkspaceSnapshot } from "./aiCore";
import { isTouchstoneFile, parseSweepFile } from "./touchstone";
import { ANTENNAS, checkDesign, DEFAULT_DESIGN, typeName, type Design } from "./studio";

type AnyObj = Record<string, unknown>;

// ---------- helpers ----------
function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function readStore<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeStore(key: string, rows: unknown[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(rows.slice(0, 50)));
  } catch {}
}

const PROJECTS_KEY = "novaa_static_projects";
const ANALYSES_KEY = "novaa_static_analyses";
const ZIP_KEYS_KEY = "novaa_zip_model_keys";
const SYNC_MAIN_KEY = "novaa_sync_main";
const SYNC_TOKEN_KEY = "novaa_gh_sync_token";

function readZipKeys(): ModelKeys {
  try {
    const r = JSON.parse(localStorage.getItem(ZIP_KEYS_KEY) || "{}") as { glm?: string; kimi?: string; google?: string; googleModel?: string };
    return { glmKey: r.glm || "", kimiKey: r.kimi || "", googleKey: r.google || "", googleModel: r.googleModel || "" };
  } catch {
    return {};
  }
}

function readSyncToken(): string {
  try {
    return localStorage.getItem(SYNC_TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

// ---------- dual-model club (mirrors /api/models) ----------
function extractKeys(body: AnyObj, headers: Headers): ModelKeys {
  const hdr = (k: string) => headers.get(k) || undefined;
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    glmKey: hdr("x-glm-key") || s(body.glmKey),
    kimiKey: hdr("x-kimi-key") || s(body.kimiKey),
    glmBaseUrl: hdr("x-glm-base") || s(body.glmBaseUrl),
    kimiBaseUrl: hdr("x-kimi-base") || s(body.kimiBaseUrl),
    glmModel: hdr("x-glm-model") || s(body.glmModel) || "glm-5.3-flash",
    kimiModel: hdr("x-kimi-model") || s(body.kimiModel) || "kimi-k3",
  };
}

async function modelsHandle(body: AnyObj, headers: Headers): Promise<Response> {
  const action = String(body.action || "status");
  if (action === "status") {
    const stored = readZipKeys();
    return json({
      glm: { hasKey: Boolean(stored.glmKey), fromEnv: false, orKeyAvailable: false },
      kimi: { hasKey: Boolean(stored.kimiKey), fromEnv: false, orKeyAvailable: false },
      google: { hasKey: Boolean(stored.googleKey), fromEnv: false },
      openrouter: { hasKey: false },
      liveReady: Boolean(stored.glmKey || stored.kimiKey || stored.googleKey),
    });
  }
  const keys = extractKeys(body, headers);
  if (action === "saveKeys") {
    try {
      const prev = readZipKeys();
      localStorage.setItem(
        ZIP_KEYS_KEY,
        JSON.stringify({
          glm: typeof body.glmKey === "string" && body.glmKey ? body.glmKey : prev.glmKey || "",
          kimi: typeof body.kimiKey === "string" && body.kimiKey ? body.kimiKey : prev.kimiKey || "",
          google: typeof body.googleKey === "string" && body.googleKey ? body.googleKey : prev.googleKey || "",
          googleModel: typeof body.googleModel === "string" && body.googleModel ? body.googleModel : prev.googleModel || "",
        })
      );
    } catch {}
    const saved = readZipKeys();
    return json({ ok: true, glmConnected: Boolean(saved.glmKey), kimiConnected: Boolean(saved.kimiKey), googleConnected: Boolean(saved.googleKey) });
  }
  if (action === "clearKeys") {
    try { localStorage.removeItem(ZIP_KEYS_KEY); } catch {}
    return json({ ok: true });
  }
  if (action === "verifyKey") {
    const which = body.which === "kimi" ? "kimi" : body.which === "google" ? "google" : "glm";
    const stored = readZipKeys();
    const key = String(
      body.key ||
        (which === "glm" ? stored.glmKey || "" : which === "kimi" ? stored.kimiKey || "" : stored.googleKey || ""),
    );
    const vkeys: ModelKeys =
      which === "glm" ? { glmKey: key } : which === "kimi" ? { kimiKey: key } : { googleKey: key };
    const r =
      which === "glm"
        ? await callGLM(vkeys, "Reply with exactly: GLM online.", "You are GLM-5.3 Flash inside Ram Antenna.", 25000)
        : which === "kimi"
          ? await callKimi(vkeys, "Reply with exactly: Kimi online.", "You are Kimi K3 inside Ram Antenna.", undefined, 40000)
          : await callGemini(vkeys, "Reply with exactly: GEMINI_OK", "You are Gemini inside Ram Antenna.", 25000);
    return json({
      ok: r.ok,
      live: r.ok,
      model: r.modelId,
      latencyMs: r.latencyMs,
      tokens: r.tokens ?? null,
      sample: r.text.slice(0, 60),
      error: r.ok ? undefined : r.error || "Connection failed",
    });
  }
  if (action === "test") {
    return json({ results: await pingBoth(keys, body.target as "glm" | "kimi" | "google" | undefined) });
  }
  if (action === "chat") {
    const out = await clubbedChat({
      message: String(body.message || ""),
      context: (body.context as { freq?: number; type?: string; gain?: number; s11?: number }) || {},
      mode: body.mode === "glm" ? "glm-only" : body.mode === "kimi" ? "kimi-only" : "clubbed",
      keys,
    });
    const contribution = (r: (typeof out)["glm"]) => ({
      model: r.modelId,
      label: r.provider === "Zhipu AI" ? "GLM-5.3 Flash" : r.provider === "Google AI Studio" ? "Gemini · AI Studio" : "Kimi K3",
      provider: r.provider,
      role: "",
      text: r.text,
      latencyMs: r.latencyMs,
      tokens: r.tokens ?? null,
      live: r.ok,
      ...(r.error ? { note: r.error } : {}),
    });
    return json({
      reply: out.fusion,
      mode: out.mode === "glm-only" ? "glm" : out.mode === "kimi-only" ? "kimi" : "club",
      live: Boolean(out.glm.ok || out.kimi.ok || out.google?.ok),
      synthesisLive: out.fusionSource === "moa-llm",
      totalLatencyMs: out.totalLatencyMs,
      models: [contribution(out.glm), contribution(out.kimi), ...(out.google ? [contribution(out.google)] : [])],
    });
  }
  if (action === "analyze") {
    return json(
      { error: "Image bundle analysis runs in the File Analyzer. Upload the file there for a full report." },
      400,
    );
  }
  return json({ error: "Unknown action" }, 400);
}

// ---------- zip endpoints: /api/models/chat, /api/models/vision ----------
async function modelsChatHandle(body: AnyObj): Promise<Response> {
  const stored = readZipKeys();
  const keys: ModelKeys = {
    glmKey: String(body.glmKey || stored.glmKey || ""),
    kimiKey: String(body.kimiKey || stored.kimiKey || ""),
    googleKey: String(body.googleKey || stored.googleKey || ""),
    googleModel: String(body.googleModel || stored.googleModel || ""),
  };
  const modeRaw = body.mode === "glm" ? "glm-only" : body.mode === "kimi" ? "kimi-only" : "clubbed";
  const out = await clubbedChat({
    message: String(body.message || ""),
    context: (body.context as { freq?: number; type?: string; gain?: number; s11?: number }) || {},
    mode: modeRaw,
    keys,
  });
  return json({
    reply: out.fusion,
    mode: body.mode === "glm" || body.mode === "kimi" ? body.mode : "club",
    live: out.glm.ok || out.kimi.ok || Boolean(out.google?.ok),
    synthesisLive: out.fusionSource === "moa-llm",
    consensus: out.glm.ok && out.kimi.ok ? 94 : undefined,
    totalLatencyMs: out.totalLatencyMs,
    models: [
      { model: out.glm.modelId || "glm-5.3-flash", label: "GLM-5.3 Flash", provider: "Zhipu AI", role: "RF physics & MATLAB", text: out.glm.text, latencyMs: out.glm.latencyMs, tokens: out.glm.tokens ?? null, live: out.glm.ok, note: out.glm.error },
      { model: out.kimi.modelId || "kimi-k3", label: "Kimi K3", provider: "Moonshot AI", role: "Vision & deep reasoning", text: out.kimi.text, latencyMs: out.kimi.latencyMs, tokens: out.kimi.tokens ?? null, live: out.kimi.ok, note: out.kimi.error },
      ...(out.google ? [{ model: out.google.modelId, label: "Gemini · AI Studio", provider: "Google AI Studio", role: "Fast synthesis & number check", text: out.google.text, latencyMs: out.google.latencyMs, tokens: out.google.tokens ?? null, live: out.google.ok, note: out.google.error }] : []),
    ],
  });
}

async function modelsVisionHandle(body: AnyObj): Promise<Response> {
  const stored = readZipKeys();
  const glmKey = String(body.glmKey || stored.glmKey || "");
  const kimiKey = String(body.kimiKey || stored.kimiKey || "");
  const fileName = String(body.fileName || "antenna.png");
  const imageDataUrl =
    typeof body.imageDataUrl === "string" && body.imageDataUrl.length < 2_500_000 ? body.imageDataUrl : "";
  const detectedFreq = Number(body.detectedFreq) || 2.4;
  const patchL = Number(body.patchL) || 30;
  const patchW = Number(body.patchW) || 30;

  const empty = {
    antennaTypeDetected: "Not identified",
    appearanceSummary: "Image review is not available. Check your GLM or OpenRouter access.",
    visibleFeatures: [] as string[],
    portsAndFeed: "Not visible",
    substrateGuess: "Not visible",
    kimiReview: "",
    kimiSuggestions: [] as string[],
    glmLive: false,
    kimiLive: false,
    glmMs: 0,
    kimiMs: 0,
    glmTokens: null as number | null,
    kimiTokens: null as number | null,
  };
  if (!glmKey || !imageDataUrl) return json(empty);

  const glmSys = `You are GLM-5.3-Flash multimodal antenna vision specialist. Analyze antenna photos, CAD renders, CST plots and spec screenshots accurately. If given a screenshot with tables or charts, READ THE TEXT IN IT accurately. Return JSON with keys: antennaType (string), summary (string, 1-2 sentences describing what is visible), features (array of 4 short strings of visible features like patch shape, slots, ground plane, symmetry), feeding (string), substrate (string). Do not infer measurements from pixel dimensions. Say "Not visible" if the evidence is missing. Be concise.`;
  let antennaTypeDetected = "Not identified";
  let appearanceSummary = "";
  let visibleFeatures: string[] = [];
  let portsAndFeed = "Not visible";
  let substrateGuess = "Not visible";
  let glmMs = 0;
  let glmTokens: number | null = null;
  try {
    const t0 = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 60000);
    let text = "";
    try {
      const r = await fetch("https://api.z.ai/api/paas/v4/chat/completions", {
        method: "POST",
        signal: ctrl.signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${glmKey}` },
        body: JSON.stringify({
          model: "glm-5.3-flash",
          thinking: { type: "enabled" },
          reasoning_effort: "low",
          max_tokens: 1500,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: glmSys },
            {
              role: "user",
              content: [
                { type: "image_url", image_url: { url: imageDataUrl } },
                {
                  type: "text",
                  text: `Inspect this antenna-related image (file: ${fileName}). Identify the antenna type, physical geometry, ports/feed and substrate/material cues. Also mention if it shows farfield polar patterns, S-parameters or a dimension table. Respond in JSON.`,
                },
              ],
            },
          ],
        }),
      });
      if (!r.ok) throw new Error(`GLM vision failed (${r.status})`);
      const payload = (await r.json()) as { choices?: { message?: { content?: string } }[]; usage?: { total_tokens?: number } };
      text = payload.choices?.[0]?.message?.content || "";
      glmTokens = payload.usage?.total_tokens ?? null;
    } finally {
      clearTimeout(timer);
    }
    glmMs = Date.now() - t0;
    let parsed: Record<string, unknown> = {};
    try {
      const m = text.match(/\{[\s\S]*\}/);
      parsed = m ? (JSON.parse(m[0]) as Record<string, unknown>) : {};
    } catch {}
    antennaTypeDetected = String(parsed.antennaType || parsed.antenna_type || "Detected Antenna");
    appearanceSummary = String(parsed.summary || text.slice(0, 500));
    visibleFeatures = Array.isArray(parsed.features) ? parsed.features.slice(0, 6).map(String) : [];
    portsAndFeed = String(parsed.feeding || parsed.feed || "Not visible");
    substrateGuess = String(parsed.substrate || "Not visible");
  } catch {
    return json(empty);
  }

  let kimiReview = "";
  let kimiSuggestions: string[] = [];
  let kimiLive = false;
  let kimiMs = 0;
  let kimiTokens: number | null = null;
  if (kimiKey) {
    const kimiSys = `You are Kimi K3, senior antenna/RF engineer at Ram Antenna Studio. Given visual extraction and geometry numbers, give a sharp expert engineering assessment (max 120 words) and 3 concise, specific improvement actions.`;
    const kPrompt = `Visual finding: ${antennaTypeDetected} — ${appearanceSummary}\nPorts/feed: ${portsAndFeed}. Substrate: ${substrateGuess}.\nThese are separate preview assumptions, not measurements: f0 = ${detectedFreq} GHz, patch = ${patchL} × ${patchW} mm.\nGive: (1) A 2–3 sentence engineering review of this antenna's expected directivity, polarization purity and bandwidth, and (2) exactly 3 bullet-pointed improvement suggestions (each under 16 words, starting with "- ").`;
    try {
      const k = await callKimi({ kimiKey }, kPrompt, kimiSys);
      kimiLive = k.ok;
      kimiMs = k.latencyMs;
      kimiTokens = k.tokens ?? null;
      const lines = k.text.split("\n").map((l) => l.trim()).filter(Boolean);
      kimiSuggestions = lines.filter((l) => /^[-•*]/.test(l)).map((l) => l.replace(/^[-•*]\s*/, "")).slice(0, 3);
      const nonBullets = lines.filter((l) => !/^[-•*]/.test(l) && !/^\d+[.)]/.test(l)).join(" ");
      kimiReview = nonBullets || k.text;
    } catch {
      kimiReview = "Kimi is unavailable. Only the image review is shown.";
    }
  }

  return json({
    antennaTypeDetected,
    appearanceSummary,
    visibleFeatures,
    portsAndFeed,
    substrateGuess,
    kimiReview,
    kimiSuggestions,
    glmLive: true,
    kimiLive,
    glmMs,
    kimiMs,
    glmTokens,
    kimiTokens,
  });
}

// ---------- ai-core / cache / kit / astra (static mirrors) ----------
const aiSession: {
  memory: Record<string, unknown>;
  activity: { id: number; kind: string; message: string; at: string }[];
  seq: number;
} = { memory: {}, activity: [], seq: 0 };

function aiLog(kind: string, message: string) {
  aiSession.activity.unshift({ id: ++aiSession.seq, kind, message, at: new Date().toISOString() });
  aiSession.activity = aiSession.activity.slice(0, 40);
}

function aiCoreHandle(method: string, body: AnyObj): Response {
  if (method === "GET") {
    return json({
      ok: true,
      engine: "Ram Antenna Core AI (built-in, keyless, always-on)",
      memory: aiSession.memory,
      autoSort: aiSession.memory.autoSort !== false,
      items: [],
      groups: {},
      activity: aiSession.activity,
      serverTime: new Date().toISOString(),
    });
  }
  const action = String(body.action || "chat");
  if (action === "ping")
    return json({ ok: true, engine: "novaa-core", time: new Date().toISOString(), autoSort: aiSession.memory.autoSort !== false });
  if (action === "setAutoSort") {
    aiSession.memory.autoSort = Boolean(body.enabled);
    if (body.log !== false)
      aiLog("settings", body.enabled ? "Full-time AI auto-sort enabled" : "Auto-sort paused (AI assistant still available)");
    return json({ ok: true, autoSort: Boolean(body.enabled) });
  }
  if (action === "clearMemory") {
    aiSession.memory = {};
    aiSession.activity = [];
    aiLog("settings", "AI memory and organizer cleared");
    return json({ ok: true });
  }
  if (action === "log") {
    const message = String(body.message || "").slice(0, 500);
    if (message) aiLog(String(body.kind || "info").slice(0, 60), message);
    return json({ ok: true });
  }
  if (action === "organize") {
    const organized = organizeWorkspace((body.snapshot || {}) as WorkspaceSnapshot);
    if (body.logActivity === true || body.reason === "manual") aiLog("sort", organized.summary);
    return json({ ok: true, organized });
  }
  const message = String(body.message || "").trim();
  if (!message) return json({ error: "message required" }, 400);
  const result = runAiCore(message.slice(0, 6000), (body.context || {}) as WorkspaceSnapshot);
  if (result.remember) Object.assign(aiSession.memory, result.remember);
  return json({ ok: true, ...result, engine: "novaa-core-keyless" });
}

function cacheClearHandle(headers: Headers): Response {
  const requestType = headers.get("x-novaa-cache");
  if (requestType !== "reset" && requestType !== "upgrade") {
    return json({ error: "Start the cache reset from Ram Antenna." }, 403);
  }
  return new Response(JSON.stringify({ ok: true, revalidated: requestType === "reset" }), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store, max-age=0",
      "Clear-Site-Data": '"cache"',
    },
  });
}

async function downloadKitHandle(): Promise<Response> {
  const zipUrl = new URL("downloads/Ram_OptionA_Kit.zip", window.location.href).href;
  const res = await fetch(zipUrl);
  if (!res.ok) return json({ error: "Desktop kit is not available on this deployment." }, 404);
  const blob = await res.blob();
  return new Response(blob, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="Ram_OptionA_Kit.zip"',
    },
  });
}

function astraHandle(method: string, body: AnyObj): Response {
  if (method === "GET") return json({ model: "gpt-6.3-astra", effort: "max", configured: false });
  if (String(body.action || "") === "check") {
    return json({
      ok: false,
      accessible: false,
      error: "Astra cloud access needs a server deployment with an API key. The built-in Ram Antenna Core AI works right here without any key.",
    });
  }
  return json({ ok: false, error: "Astra cloud is unavailable on the static site. Use the built-in Ram Antenna Core AI." });
}

// ---------- Google AI Studio (Gemini) ----------
const GEMINI_SYS =
  "You are a senior RF/antenna engineer embedded in Ram Antenna. Give concrete, quantitative engineering answers with numbers in dB, dBi, GHz, mm and percentages. Be concise, structured with short bullet points or numbered steps, and never invent citations.";

function geminiCtxLine(context: unknown): string {
  const c = (context && typeof context === "object" ? context : {}) as Record<string, unknown>;
  const num = (v: unknown, dflt: number) => (Number.isFinite(Number(v)) ? Number(v) : dflt);
  return `Current antenna context: type=${String(c.type || "Patch")}, frequency=${num(c.freq, 2.4)} GHz, substrate=${String(c.substrate || "F4BME220")} (er=${num(c.er, 2.2)}, h=${num(c.h, 1.5)} mm), gain=${num(c.gain, 7)} dBi, S11=${num(c.s11, -22)} dB, VSWR=${num(c.vswr, 1.2)}, bandwidth=${num(c.bw, 0.1)} GHz, efficiency=${Math.round(num(c.eff, 0.9) * 100)}%.`;
}

async function geminiHandle(method: string, body: AnyObj): Promise<Response> {
  const stored = readZipKeys();
  const keys: ModelKeys = {
    googleKey: String(body.googleKey || stored.googleKey || ""),
    googleModel: String(body.googleModel || stored.googleModel || ""),
  };
  const action = String(body.action || (method === "GET" ? "status" : "chat"));
  if (action === "status") {
    const has = Boolean(resolveKeys(keys).googleKey);
    return json({ configured: has, hasKey: has, model: resolveKeys(keys).googleModel });
  }
  if (action === "saveKey") {
    try {
      const prev = readZipKeys();
      localStorage.setItem(
        ZIP_KEYS_KEY,
        JSON.stringify({
          glm: prev.glmKey || "",
          kimi: prev.kimiKey || "",
          google: keys.googleKey || prev.googleKey || "",
          googleModel: keys.googleModel || prev.googleModel || "",
        }),
      );
    } catch {}
    return json({ ok: true, googleConnected: Boolean(readZipKeys().googleKey) });
  }
  const message = String(body.message || "").trim();
  if (!message) return json({ error: "message required" }, 400);
  const c = (body.context || {}) as Record<string, unknown>;
  const num = (v: unknown, dflt: number) => (Number.isFinite(Number(v)) ? Number(v) : dflt);
  const r = await callGemini(keys, `${geminiCtxLine(c)}\n\nUser question: ${message}`, GEMINI_SYS);
  if (r.ok) return json({ reply: r.text, live: true, model: r.modelId, latencyMs: r.latencyMs });
  return json({
    reply: aiReply(message, {
      freq: num(c.freq, 2.4),
      type: String(c.type || "Patch"),
      gain: num(c.gain, 7),
      s11: num(c.s11, -22),
    }),
    live: false,
    model: r.modelId,
    latencyMs: r.latencyMs,
    error: r.error,
  });
}

// ---------- router ----------
async function handleApi(pathname: string, method: string, body: AnyObj, headers: Headers): Promise<Response | null> {
  if (pathname.endsWith("/api/health")) {
    return json({
      ok: true,
      db: "static_browser",
      detail: "Static site mode — saved projects live in this browser (localStorage).",
      checkedAt: new Date().toISOString(),
    });
  }
  if (pathname.endsWith("/api/projects")) {
    return json(readStore(PROJECTS_KEY));
  }
  if (pathname.endsWith("/api/design")) {
    if (method === "GET") return json(readStore(PROJECTS_KEY));
    const input = body as unknown as DesignInput & { save?: boolean; name?: string };
    const result = simulateDesign(input);
    if (input.save) {
      const rows = readStore<AnyObj>(PROJECTS_KEY);
      rows.unshift({
        id: Date.now(),
        name: input.name || `${input.antennaType} ${input.frequencyGhz}GHz`,
        antennaType: input.antennaType,
        frequencyGhz: input.frequencyGhz,
        substrate: input.substrate,
        gainDbi: result.gain,
        efficiency: result.efficiency,
        s11Db: result.s11,
        vswr: result.vswr,
        bandwidthGhz: result.bandwidthGhz,
        params: input,
        createdAt: new Date().toISOString(),
      });
      writeStore(PROJECTS_KEY, rows);
    }
    return json(result);
  }
  if (pathname.endsWith("/api/analyze")) {
    if (method === "GET") return json(readStore(ANALYSES_KEY));
    const fileName = String(body.fileName || "").slice(0, 500);
    if (!fileName.trim()) return json({ error: "Choose a file to analyze." }, 400);
    const fileType = String(body.fileType || "unknown").slice(0, 100);
    const fileSize = Math.max(0, Math.min(2147483647, Math.floor(Number(body.fileSize) || 0)));
    const data = typeof body.touchstoneText === "string" ? body.touchstoneText : "";
    if (data.length > 8000000) return json({ error: "Use a sweep under 8 MB." }, 413);
    const touchstone = isTouchstoneFile(fileName);
    const ts = parseSweepFile(data, fileName);
    if (!ts && data)
      return json(
        {
          error: touchstone ? "No valid S-parameter sweep found. Use a full-matrix Touchstone file (.s1p/.s2p/.s3p/.touchstone) with at least two frequency samples." : "Couldn't read the frequency + S11 columns. Use a header row (e.g. Frequency_GHz, S11_dB) or put frequency first and S11 second — dB, linear magnitude, VSWR, return loss and real/imag are auto-detected.",
        },
        422,
      );
    const design: Design = checkDesign(body.design as Design) ? { ...DEFAULT_DESIGN } : { ...(body.design as Design) };
    const hint = fileName.match(/(\d+(?:\.\d+)?)\s*(ghz|mhz)/i);
    const freqHint = hint ? Number(hint[1]) * (hint[2].toLowerCase() === "ghz" ? 1 : 0.001) : null;
    const topology = ANTENNAS.find((x) => fileName.toLowerCase().includes(x.id.toLowerCase()));
    if (topology) design.antennaType = topology.id;
    if (freqHint && freqHint >= 0.1 && freqHint <= 40) design.frequencyGhz = freqHint;
    if (ts && ts.minFreqGhz >= 0.1 && ts.minFreqGhz <= 40) design.frequencyGhz = ts.minFreqGhz;
    design.name = fileName.replace(/\.[^/.]+$/, "").slice(0, 115) || "Uploaded design";
    const model = simulateDesign(design);
    const result = {
      fileName,
      fileType,
      fileSize,
      design,
      typeHint: topology?.name,
      freqHint,
      source: ts ? "sweep" : "reference",
      isImage: fileType.startsWith("image/"),
      isCST: /\.cst$/i.test(fileName),
      antennaType: typeName(design.antennaType),
      detectedFreq: ts?.minFreqGhz ?? design.frequencyGhz,
      s11: ts?.minS11 ?? model.s11,
      vswr: ts?.minVsWR ?? model.vswr,
      bandwidthGhz: ts?.bw10DbGhz ?? model.bandwidthGhz,
      gain: ts ? null : model.gain,
      efficiency: ts ? null : model.efficiency,
      s11Curve: ts?.points ?? model.s11Curve,
      realTouchstone: Boolean(touchstone && ts),
      touchstone: ts,
      model: ts ? null : model,
      geometry: ts ? null : { patchL: model.patch.L, patchW: model.patch.W, erGuess: design.dielectric },
    };
    const id = Date.now();
    const rows = readStore<AnyObj>(ANALYSES_KEY);
    rows.unshift({
      id,
      fileName,
      fileType,
      fileSize,
      detectedFreqGhz: result.detectedFreq,
      gainDbi: result.gain,
      s11Db: result.s11,
      vswr: result.vswr,
      efficiency: result.efficiency,
      result: {
        design,
        source: result.source,
        bandwidthGhz: result.bandwidthGhz,
        s11Curve: result.s11Curve.slice(0, 10000),
      },
      createdAt: new Date().toISOString(),
    });
    writeStore(ANALYSES_KEY, rows);
    return json({ ...result, id });
  }
  if (pathname.endsWith("/api/matlab-verify")) {
    return json(
      {
        ok: false,
        verified: false,
        error: "Use Connect solvers in Studio to pair your MATLAB installation. File metadata alone cannot verify a design.",
        kit: "/api/download-kit",
      },
      409,
    );
  }
  if (pathname.endsWith("/api/models/chat")) return modelsChatHandle(body);
  if (pathname.endsWith("/api/models/vision")) return modelsVisionHandle(body);
  if (pathname.endsWith("/api/ai-core")) return aiCoreHandle(method, body);
  if (pathname.endsWith("/api/cache/clear")) return cacheClearHandle(headers);
  if (pathname.endsWith("/api/download-kit")) return downloadKitHandle();
  if (pathname.endsWith("/api/models/astra")) return astraHandle(method, body);
  if (pathname.endsWith("/api/models/gemini")) return geminiHandle(method, body);
  if (pathname.endsWith("/api/models")) return modelsHandle(body, headers);
  return null;
}

// ---------- installer ----------
let installed = false;

export function installStaticApiShim(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const originalFetch: typeof fetch = window.fetch.bind(window);
  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    try {
      const rawUrl =
        typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
      const url = new URL(rawUrl, window.location.href);
      if (!url.pathname.includes("/api/")) return originalFetch(input, init);
      const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
      let body: AnyObj = {};
      const rawBody =
        init?.body ?? (input instanceof Request ? await input.clone().text() : undefined);
      if (typeof rawBody === "string" && rawBody) {
        try {
          body = JSON.parse(rawBody) as AnyObj;
        } catch {}
      }
      const headers = new Headers(
        init?.headers || (input instanceof Request ? input.headers : undefined)
      );
      const res = await handleApi(url.pathname, method, body, headers);
      if (res) return res;
    } catch {}
    return originalFetch(input, init);
  }) as typeof fetch;
}
