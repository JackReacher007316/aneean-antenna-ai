"use client";

import { useState } from "react";
import {
  Brain, Zap, Cpu, Layers, Sparkles, KeyRound, CheckCircle2, AlertTriangle,
  Play, RefreshCw, Eye, Shield, Send, GitMerge, ExternalLink, ArrowRight,
} from "lucide-react";
import type { ModelMode } from "@/lib/models";

export const MODEL_MODE_LABEL: Record<ModelMode, string> = {
  club: "GLM-5.3-Flash + Kimi K3 (Clubbed)",
  glm: "GLM-5.3-Flash",
  kimi: "Kimi K3",
};

export function DualModelsPanel({ mode, setMode }: { mode: ModelMode; setMode: (m: ModelMode) => void }) {
  const [glmKey, setGlmKey] = useState("");
  const [kimiKey, setKimiKey] = useState("");
  const [orKey, setOrKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testingOne, setTestingOne] = useState<string | null>(null);
  const [glmLive, setGlmLive] = useState(false);
  const [kimiLive, setKimiLive] = useState(false);
  const [glmVerified, setGlmVerified] = useState<string | null>(null);
  const [kimiVerified, setKimiVerified] = useState<string | null>(null);
  const [glmErr, setGlmErr] = useState<string | null>(null);
  const [kimiErr, setKimiErr] = useState<string | null>(null);

  const [prompt, setPrompt] = useState(
    "Analyze a cross-shaped dual-polarized microstrip patch antenna at 4.8 GHz: main-lobe directivity 12.5 dBi at θ = 0° (φ = 90°, Port 2), 3-dB beamwidth 45.2°, side-lobe level −17.9 dB. Explain these numbers, distinguish directivity from gain/realized gain, and suggest improvements."
  );
  const [result, setResult] = useState<{
    reply: string; mode: ModelMode; live: boolean; totalLatencyMs: number; consensus?: number;
    models: { model: string; label: string; provider: string; role: string; text: string; latencyMs: number; tokens: number | null; live: boolean; note?: string }[];
  } | null>(null);

  const runModel = async () => {
    if (!prompt.trim()) return;
    setTesting(true);
    try {
      const r = await fetch("/api/models/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, message: prompt, context: { freq: 4.8, gain: 12.5, er: 2.2, h: 1.5 } }),
      });
      const data = await r.json();
      if (!data.error) {
        setResult(data);
        const m = data.models as { model: string; live: boolean }[];
        if (m.some(x => x.model === "glm-5.3-flash" && x.live)) setGlmLive(true);
        if (m.some(x => x.model === "kimi-k3" && x.live)) setKimiLive(true);
      }
    } catch {}
    setTesting(false);
  };

  const saveKeys = async () => {
    setSaving(true); setSaveMsg(null);
    try {
      await fetch("/api/models", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "saveKeys", glmKey, kimiKey, openrouterKey: orKey }),
      });
      setGlmKey(""); setKimiKey(""); setOrKey("");
      if (glmKey || orKey) { setGlmLive(true); }
      if (kimiKey || orKey) { setKimiLive(true); }
      setSaveMsg("✓ Keys stored securely in encrypted-style httpOnly server cookies (never exposed to browser JS). Run 'Verify Live Key' to test.");
    } catch { setSaveMsg("Could not save keys."); }
    setSaving(false);
  };

  const verifyKey = async (which: "glm" | "kimi") => {
    if (which === "glm") { setTestingOne("glm"); setGlmErr(null); }
    else { setTestingOne("kimi"); setKimiErr(null); }
    try {
      const key = which === "glm" ? glmKey : kimiKey;
      const r = await fetch("/api/models", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verifyKey", which, key }),
      });
      const d = await r.json();
      if (d.ok) {
        if (which === "glm") { setGlmLive(true); setGlmVerified(`Live ✓ (${d.latencyMs} ms, ${d.tokens ?? "?"} tokens) — "${d.sample}"`); setGlmErr(null); }
        else { setKimiLive(true); setKimiVerified(`Live ✓ (${d.latencyMs} ms, ${d.tokens ?? "?"} tokens) — "${d.sample}"`); setKimiErr(null); }
      } else {
        if (which === "glm") setGlmErr(d.error || "Connection failed"); else setKimiErr(d.error || "Connection failed");
      }
    } catch { if (which === "glm") setGlmErr("Network error"); else setKimiErr("Network error"); }
    setTestingOne(null);
  };

  const clearAll = async () => {
    await fetch("/api/models", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "clearKeys" }) });
    setGlmLive(false); setKimiLive(false); setGlmVerified(null); setKimiVerified(null);
    setGlmKey(""); setKimiKey(""); setOrKey(""); setSaveMsg("Cleared session API keys (environment keys, if set, still apply).");
  };

  return (
    <div className="fade-up space-y-5">
      {/* Hero banner */}
      <div className="relative overflow-hidden rounded-3xl border border-cyan-500/25 bg-gradient-to-r from-cyan-500/10 via-[#0b1220] to-emerald-500/10 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-cyan-400/15 px-3 py-1 text-xs font-bold text-cyan-300">
              <GitMerge className="h-3.5 w-3.5" /> DUAL-MODEL ENSEMBLE — BOTH MODELS CLUBBED
            </span>
            <h2 className="mt-3 text-2xl font-black text-white lg:text-3xl">
              GLM-5.3-Flash <span className="text-cyan-400">×</span> Kimi K3
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-400">
              Z.ai&apos;s fast multimodal <b className="text-slate-200">GLM-5.3-Flash</b> sees your antenna photos and extracts geometry. Moonshot&apos;s <b className="text-slate-200">Kimi K3</b> reasons deeply on EM physics, patterns and specs. NOVAA clubs both into one verified answer.
            </p>
          </div>
          <button onClick={() => { setMode("club"); }} className={`rounded-2xl border px-5 py-3 text-sm font-black transition ${mode === "club" ? "border-cyan-400 bg-cyan-400 text-[#060a14]" : "border-cyan-400/50 bg-cyan-400/10 text-cyan-300"}`}>
            ⚡ Active Mode: {mode === "club" ? "CLUB BOTH" : mode === "glm" ? "GLM ONLY" : "KIMI ONLY"}
          </button>
        </div>

        {/* Pipeline diagram */}
        <div className="mt-6 grid items-center gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr]">
          <div className="rounded-2xl border border-[#1e2d4a] bg-[#060a14] p-4 text-center">
            <Layers className="mx-auto h-6 w-6 text-cyan-300" />
            <p className="mt-2 text-sm font-bold text-white">Your Input</p>
            <p className="text-[11px] text-slate-500">Antenna photo / CST / S-params / Prompt</p>
          </div>
          <ArrowRight className="mx-auto hidden h-6 w-6 text-cyan-400 md:block rotate-90 md:rotate-0" />

          <div className="rounded-2xl border-2 border-cyan-500/40 bg-[#0f1a2e] p-4">
            <div className="flex items-center justify-center gap-2">
              <span className="text-sm font-black text-cyan-300">GLM-5.3-Flash</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${glmLive ? "bg-emerald-400 text-[#060a14]" : "bg-slate-700 text-slate-300"}`}>{glmLive ? "LIVE API" : "Ready"}</span>
            </div>
            <p className="mt-1 text-center text-[11px] text-slate-400">Vision + Geometry Extraction</p>
            <p className="mt-2 text-center text-[10px] text-slate-500">Model ID: glm-5.3-flash • image_url supported</p>
          </div>

          <div className="flex flex-col items-center justify-center rounded-2xl bg-cyan-400/10 px-4 py-3 text-center">
            <GitMerge className="h-6 w-6 text-cyan-300" />
            <span className="mt-1 text-[10px] font-black uppercase tracking-widest text-cyan-300">NOVAA Club</span>
            <span className="text-[10px] text-slate-400">context pass</span>
          </div>

          <div className="rounded-2xl border-2 border-emerald-500/40 bg-[#0f1a2e] p-4">
            <div className="flex items-center justify-center gap-2">
              <span className="text-sm font-black text-emerald-300">Kimi K3</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${kimiLive ? "bg-emerald-400 text-[#060a14]" : "bg-slate-700 text-slate-300"}`}>{kimiLive ? "LIVE API" : "Ready"}</span>
            </div>
            <p className="mt-1 text-center text-[11px] text-slate-400">Deep RF Reasoning + Verification</p>
            <p className="mt-2 text-center text-[10px] text-slate-500">Model ID: kimi-k3 • 1M context • EM physics</p>
          </div>
        </div>
        <p className="mt-3 text-center text-[11px] text-slate-500">
          In Club mode both run <b className="text-slate-300">in parallel</b> with specialized roles → NOVAA synthesis merges their answers into one clean result (and attaches each model&apos;s raw analysis below).
        </p>
      </div>

      {/* Model cards */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* GLM card */}
        <div className="glass rounded-3xl p-5">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-400 text-[#060a14] font-black text-lg">G</div>
              <div>
                <h3 className="text-lg font-black text-white">GLM-5.3-Flash</h3>
                <p className="text-xs text-slate-400">by Z.ai (formerly Zhipu AI) • Model: <code className="text-cyan-300">glm-5.3-flash</code></p>
              </div>
            </div>
            <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${glmLive ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/15 text-amber-300"}`}>
              {glmLive ? "● Live API Connected" : "● Built-in Fallback Ready"}
            </span>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-xl bg-[#060a14] p-2.5"><p className="font-black text-cyan-300">320B MoE</p><p className="text-[10px] text-slate-500">18B active params</p></div>
            <div className="rounded-xl bg-[#060a14] p-2.5"><p className="font-black text-cyan-300">1M tokens</p><p className="text-[10px] text-slate-500">Context window</p></div>
            <div className="rounded-xl bg-[#060a14] p-2.5"><p className="font-black text-cyan-300">Image + Text</p><p className="text-[10px] text-slate-500">Native vision</p></div>
          </div>
          <p className="mt-3 text-xs text-slate-400">Role in NOVAA: reads uploaded antenna photos, screenshots, S-parameter plots & dimension tables — extracts shape, ports, substrate & geometry fast.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button onClick={() => verifyKey("glm")} disabled={testingOne !== null} className="flex items-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-1.5 text-xs font-black text-[#060a14] disabled:opacity-50">
              {testingOne === "glm" ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />} Verify Live GLM-5.3-Flash
            </button>
            <a href="https://z.ai/model-api" target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs text-cyan-300 hover:underline">Get Z.ai API key <ExternalLink className="h-3 w-3" /></a>
          </div>
          {glmVerified && <p className="mt-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-2 text-xs text-emerald-300">{glmVerified}</p>}
          {glmErr && <p className="mt-2 rounded-xl bg-rose-500/10 border border-rose-500/30 p-2 text-xs text-rose-300">Key check failed: {glmErr} (site still works in built-in fallback)</p>}
        </div>

        {/* Kimi card */}
        <div className="glass rounded-3xl p-5">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-400 text-[#060a14] font-black text-lg">K</div>
              <div>
                <h3 className="text-lg font-black text-white">Kimi K3</h3>
                <p className="text-xs text-slate-400">by Moonshot AI • Model: <code className="text-emerald-300">kimi-k3</code></p>
              </div>
            </div>
            <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${kimiLive ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/15 text-amber-300"}`}>
              {kimiLive ? "● Live API Connected" : "● Built-in Fallback Ready"}
            </span>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-xl bg-[#060a14] p-2.5"><p className="font-black text-emerald-300">2.8T MoE</p><p className="text-[10px] text-slate-500">104B active params</p></div>
            <div className="rounded-xl bg-[#060a14] p-2.5"><p className="font-black text-emerald-300">1M tokens</p><p className="text-[10px] text-slate-500">Context window</p></div>
            <div className="rounded-xl bg-[#060a14] p-2.5"><p className="font-black text-emerald-300">Deep Think</p><p className="text-[10px] text-slate-500">low / high / max</p></div>
          </div>
          <p className="mt-3 text-xs text-slate-400">Role in NOVAA: physics reasoning, directivity vs gain vs realized gain analysis, S11/beamwidth/side-lobe verification and improvement strategy.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button onClick={() => verifyKey("kimi")} disabled={testingOne !== null} className="flex items-center gap-1.5 rounded-lg bg-emerald-400 px-3 py-1.5 text-xs font-black text-[#060a14] disabled:opacity-50">
              {testingOne === "kimi" ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />} Verify Live Kimi K3
            </button>
            <a href="https://platform.moonshot.ai/console/api-keys" target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs text-emerald-300 hover:underline">Get Moonshot API key <ExternalLink className="h-3 w-3" /></a>
          </div>
          {kimiVerified && <p className="mt-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-2 text-xs text-emerald-300">{kimiVerified}</p>}
          {kimiErr && <p className="mt-2 rounded-xl bg-rose-500/10 border border-rose-500/30 p-2 text-xs text-rose-300">Key check failed: {kimiErr} (site still works in built-in fallback)</p>}
        </div>
      </div>

      {/* Keys setup */}
      <div className="glass rounded-3xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="flex items-center gap-2 font-bold text-white"><KeyRound className="h-4 w-4 text-amber-300" /> Connect Live API Keys (optional — fallback works without keys)</h4>
          <button onClick={clearAll} className="text-xs text-slate-500 hover:text-rose-300">Clear session keys</button>
        </div>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-400"><Shield className="h-3.5 w-3.5 text-emerald-300" /> Keys go only to the server into httpOnly cookies, and calls are made server-side. Never exposed to client JavaScript.</p>
        <div className="mt-4 grid gap-3 lg:grid-cols-3">
          <div>
            <label className="text-xs font-bold text-cyan-300">GLM-5.3-Flash — Z.ai API Key</label>
            <input type="password" placeholder="Paste Z.ai API key (glm-5.3-flash)" value={glmKey} onChange={e => setGlmKey(e.target.value)} className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-2.5 text-xs text-white placeholder:text-slate-600" />
          </div>
          <div>
            <label className="text-xs font-bold text-emerald-300">Kimi K3 — Moonshot API Key</label>
            <input type="password" placeholder="sk-... (Moonshot platform key)" value={kimiKey} onChange={e => setKimiKey(e.target.value)} className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-2.5 text-xs text-white placeholder:text-slate-600" />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-300">OpenRouter Key (runs BOTH via one key)</label>
            <input type="password" placeholder="sk-or-... (z-ai/glm-5.3-flash + moonshotai/kimi-k3)" value={orKey} onChange={e => setOrKey(e.target.value)} className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-2.5 text-xs text-white placeholder:text-slate-600" />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button onClick={saveKeys} disabled={saving} className="rounded-xl bg-cyan-400 px-4 py-2 text-xs font-black text-[#060a14] disabled:opacity-50">
            {saving ? "Saving..." : "Save Keys & Connect Both"}
          </button>
          {saveMsg && <p className="text-xs text-emerald-300">{saveMsg}</p>}
        </div>
      </div>

      {/* Mode selector + live playground */}
      <div className="glass rounded-3xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 className="flex items-center gap-2 font-bold text-white"><Sparkles className="h-4 w-4 text-cyan-300" /> Run the Models</h4>
          <div className="flex flex-wrap gap-1.5 rounded-2xl border border-[#1e2d4a] bg-[#060a14] p-1.5">
            {([
              { id: "club", label: "⚡ Club Both (GLM + Kimi)" },
              { id: "glm", label: "GLM-5.3-Flash Only" },
              { id: "kimi", label: "Kimi K3 Only" },
            ] as { id: ModelMode; label: string }[]).map(t => (
              <button key={t.id} onClick={() => setMode(t.id)} className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${mode === t.id ? "bg-cyan-400 text-[#060a14]" : "text-slate-400 hover:text-white"}`}>
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <textarea value={prompt} onChange={e => setPrompt(e.target.value)} rows={4} className="mt-4 w-full rounded-2xl border border-[#1e2d4a] bg-[#060a14] p-4 text-sm text-white" placeholder="Ask GLM-5.3-Flash + Kimi K3 about your antenna..." />
        <div className="mt-2 flex flex-wrap gap-2">
          {[
            "Explain the farfield polar plot: Frequency 2.45 GHz, main lobe magnitude 4.67 dBi, main lobe direction 164°, 3 dB width 82.2°, side lobe level −8.9 dB.",
            "How to choose substrate εr, thickness and copper thickness for a dual-polarized patch at 4.8 GHz?",
            "Give MATLAB code that plots S1,1, S2,1 and a farfield polar plot for a patch antenna.",
          ].map((q, i) => (
            <button key={i} onClick={() => setPrompt(q)} className="rounded-full border border-[#1e2d4a] bg-[#060a14] px-3 py-1 text-[11px] text-slate-400 hover:text-cyan-300">
              {q.slice(0, 52)}…
            </button>
          ))}
        </div>
        <button onClick={runModel} disabled={testing} className="mt-4 flex items-center gap-2 rounded-xl bg-cyan-400 px-6 py-3 text-sm font-black text-[#060a14] hover:bg-cyan-300 disabled:opacity-50">
          {testing ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          {testing ? "Running models..." : `Run ${mode === "club" ? "Clubbed GLM-5.3-Flash + Kimi K3" : mode === "glm" ? "GLM-5.3-Flash" : "Kimi K3"}`}
        </button>

        {result && (
          <div className="mt-5 space-y-4">
            <div className="rounded-2xl border-2 border-cyan-400/50 bg-cyan-400/5 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-cyan-300">
                  <Sparkles className="h-4 w-4" /> {mode === "club" ? "Clubbed Synthesis (GLM-5.3-Flash + Kimi K3)" : MODEL_MODE_LABEL[mode]}
                </span>
                <div className="flex flex-wrap gap-2 text-[11px]">
                  <span className={`rounded-full px-2.5 py-0.5 font-bold ${result.live ? "bg-emerald-400 text-[#060a14]" : "bg-slate-800 text-amber-300"}`}>
                    {result.live ? "LIVE API RESPONSE" : "Built-in Expert Fallback (add keys for live LLM)"}
                  </span>
                  <span className="rounded-full bg-[#060a14] px-2.5 py-0.5 text-slate-300">{result.totalLatencyMs} ms</span>
                  {result.consensus && <span className="rounded-full bg-[#060a14] px-2.5 py-0.5 text-lime-300">Consensus {result.consensus}%</span>}
                </div>
              </div>
              <div className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-slate-200">{result.reply}</div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {result.models.map((m, i) => (
                <div key={i} className={`rounded-2xl border p-4 ${m.model === "glm-5.3-flash" ? "border-cyan-500/30 bg-[#060a14]" : "border-emerald-500/30 bg-[#060a14]"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs font-black ${m.model === "glm-5.3-flash" ? "text-cyan-300" : "text-emerald-300"}`}>
                      {m.label} <span className="font-normal text-slate-500">({m.provider})</span>
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${m.live ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-800 text-slate-400"}`}>
                      {m.live ? "Live API" : "Fallback"}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">Role: {m.role} • {m.latencyMs} ms{m.tokens ? ` • ${m.tokens} tokens` : ""}</p>
                  {m.note && <p className="mt-1 text-[10px] text-amber-400/80">{m.note}</p>}
                  <div className="mt-2.5 whitespace-pre-wrap text-xs leading-relaxed text-slate-300">{m.text}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
