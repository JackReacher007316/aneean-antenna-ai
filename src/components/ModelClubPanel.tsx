"use client";

import { useState, useRef, useEffect } from "react";
import {
  Bot, Send, Sparkles, Brain, Zap, KeyRound, CheckCircle2, AlertTriangle, Eye, EyeOff,
  RefreshCw, Cpu, Layers, ChevronDown, ChevronUp, ExternalLink, ShieldCheck,
} from "lucide-react";
import { ModelKeyConfig, modelKeyHeaders, saveSessionKeys } from "@/lib/clientTypes";

/* eslint-disable @typescript-eslint/no-explicit-any */

interface ModelPart {
  modelId: string; provider: string; ok: boolean; text: string; latencyMs: number;
  tokens?: number; status?: string; error?: string; visionUsed?: boolean;
}
interface ClubMsg {
  role: "user" | "ai";
  text: string;
  fusionSource?: string;
  mode?: string;
  glm?: ModelPart;
  kimi?: ModelPart;
  totalLatencyMs?: number;
}

export default function ModelClubPanel({ keys, setKeys, context, onFocusKeys }: {
  keys: ModelKeyConfig;
  setKeys: (k: ModelKeyConfig) => void;
  context: { freq?: number; type?: string; gain?: number; s11?: number };
  onFocusKeys?: () => void;
}) {
  const [mode, setMode] = useState<"clubbed" | "glm-only" | "kimi-only">("clubbed");
  const [showKeys, setShowKeys] = useState(false);
  const [showSecrets, setShowSecrets] = useState(false);
  const [envStatus, setEnvStatus] = useState<{ glm?: { configuredInEnv: boolean }; kimi?: { configuredInEnv: boolean } }>({});
  const [messages, setMessages] = useState<ClubMsg[]>([
    {
      role: "ai",
      text: "Welcome to the Aneean Model Club. I run GLM-5.3 Flash (Zhipu) and Kimi K3 (Moonshot) together in parallel — GLM crunches RF physics, S-parameters and MATLAB math while Kimi K3 reasons deeply about geometry, materials and patterns, then I fuse both answers into one expert result.\n\nUpload an antenna photo in File Analyzer for Kimi K3 Vision analysis, or ask me anything below. Add your API keys in 'API Keys & Live Test' for live model inference.",
      fusionSource: "builtin-engine",
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
  const [testResults, setTestResults] = useState<ModelPart[] | null>(null);
  const [testing, setTesting] = useState(false);
  const chatRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/models", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "status" }) })
      .then(r => r.json()).then(d => setEnvStatus({ glm: d.glm, kimi: d.kimi })).catch(() => {});
  }, []);

  useEffect(() => { chatRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, loading]);

  const glmReady = Boolean(keys.glmKey || envStatus.glm?.configuredInEnv);
  const kimiReady = Boolean(keys.kimiKey || envStatus.kimi?.configuredInEnv);

  const updateKey = (patch: Partial<ModelKeyConfig>) => {
    const next = { ...keys, ...patch };
    setKeys(next);
    saveSessionKeys(next);
  };

  const runTest = async (target?: "glm" | "kimi") => {
    setTesting(true);
    setTestResults(null);
    try {
      const r = await fetch("/api/models", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", target, ...keys }),
      });
      const d = await r.json();
      setTestResults(d.results || []);
    } catch { setTestResults([]); }
    setTesting(false);
  };

  const send = async (txt?: string) => {
    const msg = (txt || input).trim();
    if (!msg || loading) return;
    setMessages(p => [...p, { role: "user", text: msg }]);
    setInput("");
    setLoading(true);
    try {
      const r = await fetch("/api/models", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "chat", message: msg, context, mode, ...keys }),
      });
      const d = await r.json();
      setMessages(p => [...p, {
        role: "ai", text: d.fusion || "No answer", fusionSource: d.fusionSource, mode: d.mode,
        glm: d.glm, kimi: d.kimi, totalLatencyMs: d.totalLatencyMs,
      }]);
      if (d.fusionSource !== "builtin-engine") setExpandedIdx(messages.length);
    } catch {
      setMessages(p => [...p, { role: "ai", text: "Network error calling the model club endpoint. Please try again." }]);
    }
    setLoading(false);
  };

  return (
    <div className="space-y-5">
      {/* ===== MODEL CARDS ===== */}
      <div className="grid gap-4 lg:grid-cols-[1fr_auto_1fr_auto_1fr] lg:items-center">
        {/* GLM */}
        <div className="rounded-3xl border border-cyan-500/40 bg-gradient-to-br from-cyan-500/15 to-[#0b1220] p-5">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-cyan-400 font-black text-[#060a14]">GLM</div>
              <div>
                <h3 className="font-black text-white">GLM-5.3 Flash</h3>
                <p className="text-xs text-slate-400">Zhipu AI • <span className="text-cyan-300">{keys.glmModel}</span></p>
              </div>
            </div>
            <span className={`rounded-full px-2.5 py-1 text-[10px] font-black ${glmReady ? "bg-emerald-400 text-[#060a14]" : "bg-slate-800 text-slate-300"}`}>
              {glmReady ? "● KEY READY" : "KEY NEEDED"}
            </span>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-300">Fast specialist for RF physics calculations, S-parameter reasoning, impedance matching & MATLAB/CST code generation.</p>
          <div className="mt-3 flex flex-wrap gap-1.5 text-[10px] text-cyan-200">
            <span className="rounded-full bg-cyan-400/10 px-2 py-1">Fast inference</span>
            <span className="rounded-full bg-cyan-400/10 px-2 py-1">200K context</span>
            <span className="rounded-full bg-cyan-400/10 px-2 py-1">Math & MATLAB</span>
          </div>
        </div>

        <div className="flex flex-col items-center justify-center text-cyan-300">
          <Sparkles className="h-7 w-7" />
          <span className="mt-1 text-[10px] font-black uppercase tracking-widest">Clubbed</span>
        </div>

        {/* Kimi */}
        <div className="rounded-3xl border border-violet-500/40 bg-gradient-to-br from-violet-500/15 to-[#0b1220] p-5">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-400 font-black text-[#060a14]">K3</div>
              <div>
                <h3 className="font-black text-white">Kimi K3</h3>
                <p className="text-xs text-slate-400">Moonshot AI • <span className="text-violet-300">{keys.kimiModel}</span></p>
              </div>
            </div>
            <span className={`rounded-full px-2.5 py-1 text-[10px] font-black ${kimiReady ? "bg-emerald-400 text-[#060a14]" : "bg-slate-800 text-slate-300"}`}>
              {kimiReady ? "● KEY READY" : "KEY NEEDED"}
            </span>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-300">Flagship deep-reasoning model with <b className="text-violet-200">native vision</b> — reads your uploaded antenna photos & CST screenshots directly.</p>
          <div className="mt-3 flex flex-wrap gap-1.5 text-[10px] text-violet-200">
            <span className="rounded-full bg-violet-400/10 px-2 py-1">1M context</span>
            <span className="rounded-full bg-violet-400/10 px-2 py-1">Native Vision</span>
            <span className="rounded-full bg-violet-400/10 px-2 py-1">Deep Reasoning</span>
          </div>
        </div>

        <div className="flex items-center justify-center text-lime-300"><span className="text-2xl font-black">→</span></div>

        {/* Fusion */}
        <div className="rounded-3xl border border-lime-400/40 bg-gradient-to-br from-lime-500/15 to-[#0b1220] p-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-lime-400 text-[#060a14]"><Brain className="h-6 w-6" /></div>
            <div>
              <h3 className="font-black text-white">Aneean Fusion</h3>
              <p className="text-xs text-lime-300">Mixture-of-Agents merger</p>
            </div>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-300">Runs both models in parallel, compares their predictions, resolves contradictions using antenna physics, and returns one verified answer.</p>
        </div>
      </div>

      {/* Key & test bar */}
      <div className="glass rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => setShowKeys(s => !s)} className="flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-black text-[#060a14] hover:bg-amber-300">
              <KeyRound className="h-4 w-4" /> {showKeys ? "Hide API Keys" : "API Keys & Endpoints"}
            </button>
            <button onClick={() => runTest()} disabled={testing} className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50">
              {testing ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />} Test Both Models Live
            </button>
            <span className="flex items-center gap-1 text-[11px] text-slate-400"><ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Keys stay in this browser session only (never saved to DB or GitHub).</span>
          </div>
          <div className="flex rounded-xl border border-[#1e2d4a] bg-[#060a14] p-1 text-xs font-bold">
            {[
              { id: "clubbed", label: "Club Both" },
              { id: "glm-only", label: "GLM only" },
              { id: "kimi-only", label: "Kimi K3 only" },
            ].map(m => (
              <button key={m.id} onClick={() => setMode(m.id as any)} className={`rounded-lg px-3 py-1.5 ${mode === m.id ? "bg-cyan-400 text-[#060a14]" : "text-slate-400 hover:text-white"}`}>{m.label}</button>
            ))}
          </div>
        </div>

        {showKeys && (
          <div className="mt-4 grid gap-4 rounded-2xl border border-[#1e2d4a] bg-[#060a14] p-4 md:grid-cols-2">
            <div className="space-y-3">
              <p className="text-sm font-black text-cyan-300">GLM-5.3 Flash — Zhipu AI</p>
              <div>
                <label className="text-[11px] font-bold text-slate-400">Zhipu API Key</label>
                <div className="mt-1 flex items-center gap-2">
                  <input type={showSecrets ? "text" : "password"} value={keys.glmKey} onChange={e => updateKey({ glmKey: e.target.value })} placeholder={envStatus.glm?.configuredInEnv ? "Using ZHIPU_API_KEY from .env (or override here)" : "Paste GLM API key (id.secret format)"}
                    className="w-full rounded-xl border border-[#1e2d4a] bg-[#0b1220] px-3 py-2 text-sm text-white" />
                  <button onClick={() => setShowSecrets(s => !s)} className="rounded-lg border border-[#1e2d4a] p-2 text-slate-300">{showSecrets ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                </div>
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-400">Endpoint</label>
                <select value={keys.glmBaseUrl} onChange={e => updateKey({ glmBaseUrl: e.target.value })} className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#0b1220] px-3 py-2 text-xs text-white">
                  <option value="https://open.bigmodel.cn/api/paas/v4">BigModel China (open.bigmodel.cn)</option>
                  <option value="https://api.z.ai/api/paas/v4">Z.AI Global (api.z.ai)</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-400">Model ID</label>
                <select value={keys.glmModel} onChange={e => updateKey({ glmModel: e.target.value })} className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#0b1220] px-3 py-2 text-xs text-white">
                  <option value="glm-5.3-flash">glm-5.3-flash (your requested model)</option>
                  <option value="glm-4.7-flash">glm-4.7-flash (free tier)</option>
                  <option value="glm-4.5-flash">glm-4.5-flash (free tier)</option>
                </select>
              </div>
              <a href="https://open.bigmodel.cn/usercenter/proj-mgmt/apikeys" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 hover:underline">
                Get key at open.bigmodel.cn (or z.ai) <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            <div className="space-y-3">
              <p className="text-sm font-black text-violet-300">Kimi K3 — Moonshot AI</p>
              <div>
                <label className="text-[11px] font-bold text-slate-400">Moonshot / Kimi API Key</label>
                <input type={showSecrets ? "text" : "password"} value={keys.kimiKey} onChange={e => updateKey({ kimiKey: e.target.value })} placeholder={envStatus.kimi?.configuredInEnv ? "Using MOONSHOT_API_KEY from .env (or override here)" : "sk-..."}
                  className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#0b1220] px-3 py-2 text-sm text-white" />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-400">Endpoint</label>
                <select value={keys.kimiBaseUrl} onChange={e => updateKey({ kimiBaseUrl: e.target.value })} className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#0b1220] px-3 py-2 text-xs text-white">
                  <option value="https://api.moonshot.ai/v1">Moonshot Global (api.moonshot.ai)</option>
                  <option value="https://api.moonshot.cn/v1">Moonshot China (api.moonshot.cn)</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-400">Model ID</label>
                <input value={keys.kimiModel} onChange={e => updateKey({ kimiModel: e.target.value })} className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#0b1220] px-3 py-2 text-xs text-white" />
                <p className="mt-1 text-[10px] text-slate-500">Default <b>kimi-k3</b> (1M context, native vision). Kimi API needs ≥$1 top-up to activate.</p>
              </div>
              <a href="https://platform.moonshot.ai/console/api-keys" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-violet-300 hover:underline">
                Get key at platform.moonshot.ai (platform.kimi.ai) <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <div className="md:col-span-2 flex flex-wrap gap-2 border-t border-[#1e2d4a] pt-3 text-xs text-slate-400">
              <p className="w-full">Tip: GLM has free Flash tiers; Kimi K3 requires a small balance on Moonshot. When keys are not added, the website automatically runs its built-in RF physics + vision engine so nothing breaks.</p>
            </div>
          </div>
        )}

        {testResults && (
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {testResults.map((t, i) => (
              <div key={i} className={`rounded-xl border p-3 text-xs ${t.ok ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200" : "border-amber-500/40 bg-amber-500/10 text-amber-200"}`}>
                <div className="flex items-center justify-between font-bold">
                  <span>{t.provider} • {t.modelId}</span>
                  <span>{t.ok ? `OK in ${t.latencyMs} ms` : t.status === "missing_key" ? "KEY MISSING" : "ERROR"}</span>
                </div>
                <p className="mt-1.5 text-white">{t.ok ? `Response: "${t.text}"` : t.error}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ===== CHAT ===== */}
      <div className="glass flex flex-col overflow-hidden rounded-3xl">
        <div className="flex items-center justify-between border-b border-[#1e2d4a] p-4">
          <div className="flex items-center gap-2.5">
            <Bot className="h-5 w-5 text-lime-300" />
            <h3 className="font-black text-white">Clubbed AI Chat {mode === "clubbed" ? "(GLM-5.3 Flash + Kimi K3)" : mode === "glm-only" ? "(GLM-5.3 Flash)" : "(Kimi K3)"}</h3>
          </div>
          <span className="text-xs text-slate-400">Context: {context.type || "Patch"} @ {context.freq ?? 2.4} GHz</span>
        </div>

        <div className="max-h-[560px] min-h-[360px] flex-1 space-y-4 overflow-y-auto p-4">
          {messages.map((m, i) => (
            <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              {m.role === "user" ? (
                <div className="max-w-[80%] rounded-2xl bg-cyan-400 p-3.5 text-sm font-semibold text-[#060a14]">{m.text}</div>
              ) : (
                <div className="w-full max-w-[92%] space-y-2">
                  <div className="rounded-2xl border border-[#1e2d4a] bg-[#060a14] p-4">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-black ${
                        m.fusionSource === "moa-llm" ? "bg-lime-400 text-[#060a14]" :
                        m.fusionSource === "single-model" ? "bg-cyan-400 text-[#060a14]" : "bg-slate-700 text-slate-200"}`}>
                        {m.fusionSource === "moa-llm" ? "✦ CLUBBED FUSION (GLM + KIMI)" :
                         m.fusionSource === "single-model" ? (m.glm?.ok ? "GLM-5.3 Flash (Live)" : "Kimi K3 (Live)") :
                         m.fusionSource === "local-composer" ? "✦ CLUBBED (Local Merger)" : "Aneean Built-in Physics Engine"}
                      </span>
                      {m.totalLatencyMs ? <span className="text-[10px] text-slate-500">{(m.totalLatencyMs / 1000).toFixed(2)}s</span> : null}
                    </div>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-200">{m.text}</p>

                    {(m.glm || m.kimi) && (
                      <div className="mt-3 border-t border-[#1e2d4a] pt-2.5">
                        <button onClick={() => setExpandedIdx(expandedIdx === i ? null : i)} className="flex items-center gap-1.5 text-xs font-bold text-cyan-300 hover:text-cyan-200">
                          {expandedIdx === i ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                          {expandedIdx === i ? "Hide" : "Show"} individual model answers (GLM & Kimi side by side)
                        </button>
                        {expandedIdx === i && (
                          <div className="mt-3 grid gap-3 md:grid-cols-2">
                            {[m.glm, m.kimi].map((part, k) => part ? (
                              <div key={k} className={`rounded-xl border p-3 text-xs ${part.provider === "Zhipu AI" ? "border-cyan-500/30 bg-cyan-500/5" : "border-violet-500/30 bg-violet-500/5"}`}>
                                <div className="flex items-center justify-between font-bold">
                                  <span className={part.provider === "Zhipu AI" ? "text-cyan-300" : "text-violet-300"}>{part.provider === "Zhipu AI" ? "GLM-5.3 Flash" : "Kimi K3"} • {part.modelId}</span>
                                  {part.ok && <span className="text-[10px] text-slate-400">{part.latencyMs}ms</span>}
                                </div>
                                <p className="mt-2 whitespace-pre-wrap leading-relaxed text-slate-200">{part.ok ? part.text : part.error || "Not selected."}</p>
                              </div>
                            ) : null)}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))}
          {loading && (
            <div className="flex items-center gap-3 rounded-2xl border border-lime-500/30 bg-[#060a14] p-4 text-sm text-lime-300">
              <RefreshCw className="h-4 w-4 animate-spin" /> Running GLM-5.3 Flash & Kimi K3 in parallel → fusing answers...
            </div>
          )}
          <div ref={chatRef} />
        </div>

        <div className="border-t border-[#1e2d4a] p-3">
          <div className="mb-2 flex flex-wrap gap-1.5">
            {["How to boost gain to 10 dBi at 4.8 GHz?", "Explain directivity vs gain vs realized gain", "Design a dual-pol cross patch for 4.8 GHz", "Generate MATLAB script for my antenna"].map(q => (
              <button key={q} onClick={() => send(q)} className="rounded-full border border-[#1e2d4a] bg-[#060a14] px-3 py-1 text-[11px] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300">{q}</button>
            ))}
          </div>
          <div className="flex gap-2">
            <input value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => e.key === "Enter" && send()} placeholder="Ask both models about your antenna..." className="flex-1 rounded-xl border border-[#1e2d4a] bg-[#060a14] px-4 py-3 text-sm text-white placeholder:text-slate-500" />
            <button onClick={() => send()} disabled={loading} className="flex items-center gap-2 rounded-xl bg-lime-400 px-5 py-3 text-sm font-black text-[#060a14] hover:bg-lime-300 disabled:opacity-50"><Send className="h-4 w-4" /> Ask Club</button>
          </div>
        </div>
      </div>
    </div>
  );
}
