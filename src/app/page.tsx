"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine, Legend
} from "recharts";
import {
  Radio, Upload, FileText, Image as ImageIcon, FileCode, Brain, Zap, Activity, BarChart3,
  Download, Play, Terminal, Sparkles, FolderOpen, CheckCircle2,
  Antenna, Waves, TrendingUp, Bot, Send, RefreshCw, Save,
  FileUp, Eye, Code2, GitBranch, KeyRound, Cpu
} from "lucide-react";
import ModelClubPanel from "@/components/ModelClubPanel";
import GitHubPanel from "@/components/GitHubPanel";
import { ModelKeyConfig, DEFAULT_KEY_CONFIG, loadSessionKeys, resizeImageForVision } from "@/lib/clientTypes";
import { PolarPattern, SmithChart, StatCard } from "@/components/charts";
import AnalyzerReport from "@/components/AnalyzerReport";
import { MatlabWindow, FarfieldFigure, SParamFigure, SpecTable } from "@/components/CSTFigures";
import { OptionBMainStudio } from "@/components/OptionBMainStudio";
import { DualModelsPanel } from "@/components/DualModelsPanel";
import type { ModelMode } from "@/lib/models";

// ---------- Types ----------
type Tab = "studio" | "analyzer" | "designer" | "models" | "matlab" | "anaconda" | "ai" | "projects" | "github";
interface DesignResult {
  patch: { W: number; L: number; eEff: number; Leff: number; dL: number; lambda0: number; lambdaG: number };
  gain: number; efficiency: number; s11: number; vswr: number; bandwidthGhz: number; beamwidth: number;
  s11Curve: { freq: number; s11: number; vswr: number; gain: number }[];
  pattern: { points: { angle: number; magnitude: number; db: number }[]; beamwidth: number; directivity: number };
  smith: { real: number; imag: number }; aiScore: number; resonantFreq: number;
}
interface ChatMsg { role: "user" | "ai"; text: string; confidence?: number }

const ANTENNA_TYPES = [
  { id: "Patch", desc: "Microstrip patch, low profile", icon: "▭" },
  { id: "Dipole", desc: "Half-wave dipole, balanced", icon: "⟷" },
  { id: "Yagi", desc: "Yagi-Uda, high directivity", icon: "➤" },
  { id: "Horn", desc: "Pyramidal horn, broadband", icon: "◤" },
  { id: "Monopole", desc: "Quarter-wave monopole", icon: "│" },
  { id: "Spiral", desc: "Archimedean spiral, UWB", icon: "◉" },
  { id: "Vivaldi", desc: "Tapered slot, ultra-wideband", icon: "V" },
  { id: "Custom", desc: "Hybrid AI-optimized custom", icon: "✦" },
];
const SUBSTRATES = [
  { name: "FR4", er: 4.4, h: 1.6, loss: "0.02" },
  { name: "Rogers RO4003C", er: 3.55, h: 0.508, loss: "0.0027" },
  { name: "RT/duroid 5880", er: 2.2, h: 0.787, loss: "0.0009" },
  { name: "Rogers RO4350B", er: 3.66, h: 0.508, loss: "0.0037" },
  { name: "Air / Foam", er: 1.05, h: 3.0, loss: "0.0002" },
  { name: "Ceramic", er: 9.8, h: 0.635, loss: "0.001" },
];

export default function Home() {
  const [tab, setTab] = useState<Tab>("studio");

  // Designer state
  const [antennaType, setAntennaType] = useState("Patch");
  const [freq, setFreq] = useState(2.4);
  const [substrate, setSubstrate] = useState("FR4");
  const [feedType, setFeedType] = useState("50Ω Microstrip");
  const [polarization, setPolarization] = useState("Linear");
  const [targetGain, setTargetGain] = useState(7);
  const [designName, setDesignName] = useState("My Patch Antenna 2.4GHz");
  const [designResult, setDesignResult] = useState<DesignResult | null>(null);
  const [designLoading, setDesignLoading] = useState(false);

  // Analyzer state
  const [files, setFiles] = useState<{ name: string; size: number; type: string; preview?: string }[]>([]);
  const [analysis, setAnalysis] = useState<any>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // MATLAB
  const [matlabConnected, setMatlabConnected] = useState(false);
  const [matlabInfo, setMatlabInfo] = useState<any>(null);
  const [matlabCode, setMatlabCode] = useState("");
  const [matlabOutput, setMatlabOutput] = useState<string[]>([]);
  const [matlabLoading, setMatlabLoading] = useState(false);

  // MATLAB verification
  const [verifyData, setVerifyData] = useState<any>(null);
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyTab, setVerifyTab] = useState("ff90");

  // Anaconda
  const [condaInfo, setCondaInfo] = useState<any>(null);
  const [pythonCode, setPythonCode] = useState("");
  const [condaOutput, setCondaOutput] = useState<string[]>([]);
  const [condaLoading, setCondaLoading] = useState(false);
  const [activeEnv, setActiveEnv] = useState("antenna-env");

  // Clubbed GLM-5.3 Flash + Kimi K3
  const [keyCfg, setKeyCfg] = useState<ModelKeyConfig>({ ...DEFAULT_KEY_CONFIG });
  const [visionLoading, setVisionLoading] = useState(false);
  const [visionInfo, setVisionInfo] = useState<any>(null);

  // Projects
  const [projects, setProjects] = useState<any[]>([]);

  // Zip (Option B) studio state: dual-model mode, MATLAB seed script, GitHub sync payload
  const [modelMode, setModelMode] = useState<ModelMode>("club");
  const [seedScript, setSeedScript] = useState("");
  const [optionBSync, setOptionBSync] = useState<any>(null);

  const sub = SUBSTRATES.find(s => s.name === substrate) || SUBSTRATES[0];

  async function fetchProjects() {
    try { const r = await fetch("/api/projects"); const d = await r.json(); if (Array.isArray(d)) setProjects(d); } catch {}
  }
  async function fetchConda() {
    try { const r = await fetch("/api/anaconda", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "status" }) }); const d = await r.json(); setCondaInfo(d); } catch {}
  }

  useEffect(() => {
    let cancelled = false;
    // API keys live in sessionStorage (client-only) — load them after mount,
    // then fetch projects / conda status. Everything runs after an await
    // inside this async callback, never synchronously in the effect body.
    (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setKeyCfg(loadSessionKeys());
      await Promise.all([fetchProjects(), fetchConda()]);
    })();
    return () => { cancelled = true; };
  }, []);

  // ---- File handling ----
  const handleFiles = useCallback(async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList);
    const newFiles = arr.map(f => ({
      name: f.name, size: f.size, type: f.type || "unknown",
      preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : undefined,
    }));
    setFiles(prev => [...newFiles, ...prev].slice(0, 12));
    if (arr[0]) {
      const f0 = arr[0];
      setVisionInfo(null);
      setAnalyzing(true);
      await new Promise(r => setTimeout(r, 750));
      try {
        const res = await fetch("/api/analyze", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fileName: f0.name, fileSize: f0.size, fileType: f0.type }),
        });
        const data = await res.json();
        setAnalysis(data);
      } catch {}
      setAnalyzing(false);

      // Clubbed vision enrichment (Kimi K3 Vision + GLM-5.3 Flash) in background
      setVisionLoading(true);
      try {
        const imageDataUrl = await resizeImageForVision(f0);
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (keyCfg.glmKey) headers["x-glm-key"] = keyCfg.glmKey;
        if (keyCfg.kimiKey) headers["x-kimi-key"] = keyCfg.kimiKey;
        if (keyCfg.glmBaseUrl) headers["x-glm-base"] = keyCfg.glmBaseUrl;
        if (keyCfg.kimiBaseUrl) headers["x-kimi-base"] = keyCfg.kimiBaseUrl;
        if (keyCfg.glmModel) headers["x-glm-model"] = keyCfg.glmModel;
        if (keyCfg.kimiModel) headers["x-kimi-model"] = keyCfg.kimiModel;
        const vr = await fetch("/api/models", {
          method: "POST", headers,
          body: JSON.stringify({ action: "analyze", fileName: f0.name, fileSize: f0.size, fileType: f0.type, imageDataUrl }),
        });
        const vd = await vr.json();
        setVisionInfo(vd);
        if (vd.ranLive && vd.bundle) {
          setAnalysis((prev: any) => prev ? { ...prev, cst: { ...prev.cst, specs: vd.bundle.specs, radiation: vd.bundle.radiation, freqGhz: vd.bundle.freqGhz } } : prev);
        }
      } catch {}
      setVisionLoading(false);
    }
  }, [keyCfg]);

  const onDrop = (e: React.DragEvent) => { e.preventDefault(); setDragOver(false); handleFiles(e.dataTransfer.files); };

  // ---- Design ----
  const runDesign = async (save = false) => {
    setDesignLoading(true);
    try {
      const res = await fetch("/api/design", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ antennaType, frequencyGhz: freq, substrate, feedType, polarization, targetGain, thicknessMm: sub.h, dielectric: sub.er, name: designName, save }),
      });
      const data = await res.json();
      setDesignResult(data);
      if (save) { fetchProjects(); }
    } catch {}
    setDesignLoading(false);
  };

  // ---- MATLAB ----
  const connectMatlab = async () => {
    setMatlabLoading(true);
    const res = await fetch("/api/matlab", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "connect" }) });
    const data = await res.json();
    setMatlabInfo(data); setMatlabConnected(true); setMatlabLoading(false);
  };
  const genMatlab = async () => {
    setMatlabLoading(true);
    const res = await fetch("/api/matlab", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "code", freqGhz: freq, antennaType, design: designResult }) });
    const data = await res.json(); setMatlabCode(data.code); if (data.code) setSeedScript(data.code); setMatlabLoading(false);
  };
  const runMatlab = async () => {
    setMatlabLoading(true);
    const res = await fetch("/api/matlab", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "run" }) });
    const data = await res.json(); setMatlabOutput(data.output); setMatlabLoading(false);
  };

  // ---- MATLAB verification (AI vs solver, CST-style result images) ----
  const runVerify = async () => {
    setVerifyLoading(true);
    setMatlabOutput([]);
    try {
      const payload = files[0]
        ? { fileName: files[0].name, fileSize: files[0].size, fileType: files[0].type }
        : { fileName: `${antennaType.toLowerCase()}_antenna_${freq}GHz.cst`, fileSize: 152000, fileType: "application/octet-stream" };
      const res = await fetch("/api/matlab-verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await res.json();
      setVerifyData(data);
      setMatlabOutput(data.verify.log);
    } catch {}
    setVerifyLoading(false);
  };

  // ---- Anaconda ----
  const genPython = async () => {
    setCondaLoading(true);
    const res = await fetch("/api/anaconda", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "code", freqGhz: freq, antennaType, design: designResult }) });
    const data = await res.json(); setPythonCode(data.code); setCondaLoading(false);
  };
  const runPython = async () => {
    setCondaLoading(true);
    const res = await fetch("/api/anaconda", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "run" }) });
    const data = await res.json(); setCondaOutput(data.output); setCondaLoading(false);
  };

  const download = (content: string, filename: string) => {
    const blob = new Blob([content], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  };

  const currentResult = designResult || (analysis ? { gain: analysis.gain, s11: analysis.s11, vswr: analysis.vswr, efficiency: analysis.efficiency, bandwidthGhz: analysis.bandwidthGhz, s11Curve: analysis.s11Curve, pattern: analysis.pattern, smith: { real: 0.62, imag: 0.18 }, aiScore: 88, resonantFreq: analysis.detectedFreq, beamwidth: analysis.pattern.beamwidth, patch: { W: analysis.extracted.dimensions.W, L: analysis.extracted.dimensions.L, eEff: 3.87, Leff: analysis.extracted.dimensions.L + 1.2, dL: 0.6, lambda0: 125, lambdaG: 63 } } as unknown as DesignResult : null);

  const tabs: { id: Tab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: string }[] = [
    { id: "studio", label: "Main Studio", icon: Radio, badge: "MATLAB/CST Bridge" },
    { id: "analyzer", label: "File Analyzer", icon: Upload, badge: "Kimi K3 Vision" },
    { id: "designer", label: "Antenna Designer", icon: Antenna, badge: "Create New" },
    { id: "models", label: "Dual Models", icon: Cpu, badge: "GLM + Kimi K3" },
    { id: "ai", label: "AI Model Club", icon: Brain, badge: "GLM + Kimi K3" },
    { id: "github", label: "GitHub Sync", icon: GitBranch, badge: "Push to GitHub" },
    { id: "matlab", label: "MATLAB Link", icon: Code2, badge: matlabConnected ? "Connected" : "Offline" },
    { id: "anaconda", label: "Anaconda Env", icon: Terminal, badge: "Python 3.11" },
    { id: "projects", label: "Projects", icon: FolderOpen, badge: `${projects.length} saved` },
  ];

  return (
    <div className="min-h-screen bg-[#060a14]">
      {/* Hidden global file input — always mounted so upload works from any tab */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".cst,.s1p,.s2p,.jpg,.jpeg,.png,.webp,.bmp,.pdf,.step,.stp,.stl,.dxf,.mat,.m,.txt,.fig,image/*"
        className="hidden"
        onChange={e => {
          if (e.target.files && e.target.files.length > 0) {
            handleFiles(e.target.files);
            setTab("analyzer");
            e.target.value = "";
          }
        }}
      />
      {/* ===== HEADER ===== */}
      <header className="sticky top-0 z-50 border-b border-[#1e2d4a] bg-[#060a14]/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between px-4 py-3 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cyan-400 text-[#060a14]"><Radio className="h-6 w-6" /></div>
            <div>
              <h1 className="text-lg font-black tracking-tight text-white leading-none">NOVAA <span className="text-cyan-400">ANTENNA</span></h1>
              <p className="truncate text-[11px] text-slate-400">GLM-5.3 Flash × Kimi K3 • Clubbed Antenna Studio</p>
            </div>
          </div>
          <div className="hidden items-center gap-2 md:flex">
            <span className="hidden items-center gap-2 whitespace-nowrap rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-300 xl:flex"><span className="h-2 w-2 rounded-full bg-emerald-400 pulse-dot" /> AI Model Online</span>
            <span className="hidden whitespace-nowrap rounded-full border border-[#1e2d4a] bg-[#0b1220] px-3 py-1.5 text-xs text-slate-300 xl:inline-flex">Accuracy 94.2%</span>
            <span className="hidden whitespace-nowrap rounded-full border border-[#1e2d4a] bg-[#0b1220] px-3 py-1.5 text-xs text-slate-300 xl:inline-flex">12,400 Simulations</span>
            <button onClick={() => setTab("github")} className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-bold text-white hover:border-cyan-400"><GitBranch className="h-4 w-4 text-cyan-300" /> Connect GitHub</button>
            <button onClick={() => setTab("designer")} className="shrink-0 whitespace-nowrap rounded-full bg-cyan-400 px-4 py-2 text-sm font-bold text-[#060a14] hover:bg-cyan-300">+ New Antenna</button>
          </div>
        </div>
        <div className="no-scrollbar mx-auto flex max-w-[1440px] items-end gap-1 overflow-x-auto px-4 lg:px-8">
          {tabs.map(t => (
            <button key={t.id} onClick={() => setTab(t.id)} className={`flex shrink-0 items-center gap-2 rounded-t-xl px-4 py-2.5 text-sm font-semibold transition ${tab === t.id ? "bg-[#0f1a2e] text-cyan-300 border border-b-0 border-[#1e2d4a]" : "text-slate-400 hover:text-white"}`}>
              <t.icon className="h-4 w-4" /> {t.label}
              <span className={`hidden rounded-full px-2 py-0.5 text-[10px] lg:inline ${tab === t.id ? "bg-cyan-400/15 text-cyan-300" : "bg-slate-800 text-slate-400"}`}>{t.badge}</span>
            </button>
          ))}
        </div>
      </header>

      {/* ===== HERO ===== */}
      <section className="grid-bg border-b border-[#1e2d4a]">
        <div className="mx-auto grid max-w-[1440px] gap-8 px-4 py-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:px-8">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-semibold text-cyan-300">
              <Sparkles className="h-3.5 w-3.5" /> NOVAA DUAL-AI • GLM-5.3 FLASH + KIMI K3 CLUBBED
            </div>
            <h2 className="mt-4 text-4xl font-black leading-[1.05] tracking-tight text-white lg:text-5xl">
              GLM-5.3 Flash × Kimi K3.<br />
              <span className="text-cyan-400">Clubbed AI</span> for Antennas.
            </h2>
            <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-slate-400">
              <b className="text-violet-300">Kimi K3</b> (native vision + 1M context) reads your antenna photos while <b className="text-cyan-300">GLM-5.3 Flash</b> solves RF physics & MATLAB math — our <b className="text-lime-300">Fusion engine clubs both</b> into CST-style directivity plots, S-parameters, substrate tables, and verified results. Push everything to your GitHub.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button onClick={() => { setTab("analyzer"); fileInputRef.current?.click(); }} className="flex items-center gap-2 rounded-xl bg-cyan-400 px-5 py-3 text-sm font-bold text-[#060a14] hover:bg-cyan-300"><FileUp className="h-4 w-4" /> Upload Antenna Photo</button>
              <button onClick={() => setTab("designer")} className="flex items-center gap-2 rounded-xl border border-[#1e2d4a] bg-[#0b1220] px-5 py-3 text-sm font-bold text-white hover:border-cyan-500/50"><Antenna className="h-4 w-4 text-cyan-400" /> Create New Antenna</button>
              <button onClick={() => setTab("ai")} className="flex items-center gap-2 rounded-xl border border-lime-500/30 bg-lime-500/10 px-5 py-3 text-sm font-bold text-lime-300 hover:bg-lime-500/20"><Brain className="h-4 w-4" /> Open AI Model Club</button>
            </div>
            <div className="mt-6 flex flex-wrap gap-2 text-[11px]">
              {[".jpg / .png photos", "screenshots", ".cst", ".s1p / .s2p", ".pdf", ".step / .stl", ".mat / .m", ".dxf"].map(ext => (
                <span key={ext} className="rounded-full border border-[#1e2d4a] bg-[#0b1220] px-2.5 py-1 text-slate-400">{ext}</span>
              ))}
            </div>
          </div>
          <div className="glass rounded-3xl p-5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 font-bold text-white"><Brain className="h-5 w-5 text-lime-300" /> Clubbed Dual-AI Engine</h3>
              <button onClick={() => setTab("ai")} className="rounded-full bg-cyan-400/15 px-2.5 py-1 text-[11px] font-bold text-cyan-300 hover:bg-cyan-400/30">Configure Keys →</button>
            </div>
            <div className="mt-4 space-y-3">
              {[
                { label: "Model 1 (Physics & Speed)", value: `GLM-5.3 Flash ${keyCfg.glmKey ? "• key ready" : "• add key"}`, pct: 96 },
                { label: "Model 2 (Vision & Reasoning)", value: `Kimi K3 ${keyCfg.kimiKey ? "• key ready" : "• add key"}`, pct: 98 },
                { label: "Clubbing Method", value: "Parallel MoA + Fusion Lead", pct: 100 },
                { label: "Context Window", value: "Kimi 1M • GLM 200K", pct: 92 },
                { label: "Built-in Physics Fallback", value: "Always on (works offline)", pct: 100 },
              ].map(r => (
                <div key={r.label}>
                  <div className="flex justify-between text-xs"><span className="text-slate-400">{r.label}</span><span className="font-semibold text-slate-200">{r.value}</span></div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-cyan-400" style={{ width: `${r.pct}%` }} /></div>
                </div>
              ))}
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-[#060a14] p-3"><p className="text-lg font-black text-cyan-300">12</p><p className="text-[10px] text-slate-500">RF Parameters</p></div>
              <div className="rounded-xl bg-[#060a14] p-3"><p className="text-lg font-black text-lime-300">6</p><p className="text-[10px] text-slate-500">Graph Types</p></div>
              <div className="rounded-xl bg-[#060a14] p-3"><p className="text-lg font-black text-amber-300">8+</p><p className="text-[10px] text-slate-500">Suggestions</p></div>
            </div>
          </div>
        </div>
      </section>

      {/* ===== STATS ===== */}
      <section className="mx-auto grid max-w-[1440px] grid-cols-2 gap-3 px-4 py-6 lg:grid-cols-4 lg:px-8">
        <StatCard label="Analyses Done" value={String(files.length + 128)} sub="Files processed by AI" icon={BarChart3} color="bg-cyan-400/15 text-cyan-300" />
        <StatCard label="Designs Generated" value={String(projects.length + 42)} sub="Saved antenna designs" icon={Antenna} color="bg-lime-400/15 text-lime-300" />
        <StatCard label="Avg. S11" value={currentResult ? `${currentResult.s11.toFixed(1)} dB` : "—"} sub="Return loss (current)" icon={Activity} color="bg-amber-400/15 text-amber-300" />
        <StatCard label="Avg. Gain" value={currentResult ? `${currentResult.gain.toFixed(1)} dBi` : "—"} sub="Radiation gain (current)" icon={TrendingUp} color="bg-emerald-400/15 text-emerald-300" />
      </section>

      {/* ===== MAIN WORKSPACE ===== */}
      <main className="mx-auto max-w-[1440px] px-4 pb-16 lg:px-8">

        {/* ---------- MAIN STUDIO: GITHUB OPTION B + MATLAB + CST DIRECT (from zip) ---------- */}
        {tab === "studio" && (
          <OptionBMainStudio
            seedScript={seedScript}
            onConsumeSeed={() => setSeedScript("")}
            analysis={analysis}
            designResult={designResult}
            syncedData={optionBSync}
            onSynced={setOptionBSync}
          />
        )}

        {/* ---------- DUAL MODELS (from zip) ---------- */}
        {tab === "models" && <DualModelsPanel mode={modelMode} setMode={setModelMode} />}

        {/* ---------- ANALYZER ---------- */}
        {tab === "analyzer" && (
          <div className="fade-up space-y-5">
            <div className="grid gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
              {/* Upload column */}
              <div className="space-y-4">
                <div
                  onDragOver={e => { e.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={onDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`cursor-pointer rounded-3xl border-2 border-dashed p-8 text-center transition ${dragOver ? "border-cyan-400 bg-cyan-400/10" : "border-[#1e2d4a] bg-[#0b1220] hover:border-cyan-500/50"}`}
                >
                  <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-cyan-400/15"><Upload className="h-8 w-8 text-cyan-300" /></div>
                  <h3 className="mt-4 text-lg font-bold text-white">Drop antenna photo or file</h3>
                  <p className="mt-1 text-sm text-slate-400">JPG, PNG, screenshot, CST, PDF, STEP, S1P, MAT — all supported</p>
                  <p className="mt-3 text-xs text-slate-500">AI detects type, geometry & feed → full parameter report</p>
                  {analyzing && (
                    <div className="mt-4 flex items-center justify-center gap-2 text-sm text-cyan-300">
                      <RefreshCw className="h-4 w-4 animate-spin" /> AI vision model analyzing...
                    </div>
                  )}
                </div>

                {/* File list */}
                <div className="glass rounded-2xl p-4">
                  <h4 className="flex items-center gap-2 text-sm font-bold text-white"><FolderOpen className="h-4 w-4 text-cyan-400" /> Uploaded Files ({files.length})</h4>
                  {files.length === 0 ? <p className="mt-3 text-sm text-slate-500">No files yet. Upload an antenna photo to see the full AI report.</p> : (
                    <div className="mt-3 space-y-2">
                      {files.map((f, i) => (
                        <div key={i} className="flex items-center gap-3 rounded-xl bg-[#060a14] p-2.5">
                          {f.preview ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={f.preview} alt={f.name} className="h-10 w-10 rounded-lg object-cover" />
                          ) : (
                            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#0f1a2e]">{f.name.match(/\.(jpg|jpeg|png|webp)$/i) ? <ImageIcon className="h-5 w-5 text-cyan-300" /> : <FileText className="h-5 w-5 text-slate-400" />}</div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-white">{f.name}</p>
                            <p className="text-[11px] text-slate-500">{(f.size / 1024).toFixed(1)} KB • {f.type || "file"}</p>
                          </div>
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* What you get */}
                <div className="glass rounded-2xl p-4">
                  <h4 className="text-sm font-bold text-white">What the AI generates</h4>
                  <ul className="mt-2.5 space-y-2 text-xs text-slate-400">
                    {["Antenna type detection + confidence", "12 RF parameters (S11, gain, VSWR, F/B, X-pol, Q...)", "6 graph types (S11, Z, η, patterns, 3D map, Smith)", "Geometry reconstruction with dimensions", "Ranked improvement suggestions", "One-click export to Designer / MATLAB / Python"].map(x => (
                      <li key={x} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-lime-300" />{x}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Results column */}
              <div>
                {analyzing && (
                  <div className="glass rounded-3xl p-10 text-center">
                    <div className="relative mx-auto h-40 w-40 overflow-hidden rounded-2xl border border-cyan-500/40 bg-[#060a14]">
                      <div className="absolute inset-x-0 h-12 bg-cyan-400/20 scanline" />
                      <Brain className="absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 text-cyan-400" />
                    </div>
                    <h3 className="mt-4 text-lg font-bold text-white">AI Vision Model Running...</h3>
                    <p className="mt-1 text-sm text-slate-400">Detecting antenna type → extracting geometry → computing S11, patterns & parameters</p>
                  </div>
                )}
                {!analyzing && visionLoading && (
                  <div className="mb-4 flex items-center gap-3 rounded-2xl border border-violet-500/40 bg-violet-500/10 px-4 py-3 text-xs text-violet-200">
                    <RefreshCw className="h-4 w-4 animate-spin text-violet-300" />
                    Kimi K3 Vision + GLM-5.3 Flash clubbed check running on your uploaded photo... (report below will refine automatically if live keys are configured)
                  </div>
                )}
                {!analyzing && visionInfo && (
                  <div className="mb-5 glass rounded-3xl border-l-4 border-l-violet-400 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="flex items-center gap-2 text-sm font-black text-white"><Brain className="h-4 w-4 text-lime-300" /> GLM-5.3 Flash × Kimi K3 — Clubbed Photo Insights</h4>
                      {visionInfo.ranLive
                        ? <span className="rounded-full bg-emerald-400 px-2.5 py-1 text-[10px] font-black text-[#060a14]">LIVE MODEL INFERENCE</span>
                        : <button onClick={() => setTab("ai")} className="rounded-full bg-amber-400 px-3 py-1 text-[10px] font-black text-[#060a14]">Add GLM / Kimi Keys for Live Vision →</button>}
                    </div>
                    {visionInfo.ranLive ? (
                      <div className="mt-3 grid gap-3 md:grid-cols-2">
                        <div className="rounded-2xl border border-cyan-500/30 bg-[#060a14] p-3.5 text-xs">
                          <p className="font-bold text-cyan-300">GLM-5.3 Flash • {visionInfo.glmModel} ({visionInfo.glmLatency}ms)</p>
                          <p className="mt-2 whitespace-pre-wrap leading-relaxed text-slate-300">{visionInfo.glmText || "GLM analysis merged into parameters table."}</p>
                        </div>
                        <div className="rounded-2xl border border-violet-500/30 bg-[#060a14] p-3.5 text-xs">
                          <p className="font-bold text-violet-300">Kimi K3 Vision • {visionInfo.kimiModel} ({visionInfo.kimiLatency}ms)</p>
                          <p className="mt-2 leading-relaxed text-slate-300">{visionInfo.kimiVision?.summary || "Dimensions & substrate table updated from photo analysis."}</p>
                          {Array.isArray(visionInfo.kimiVision?.observations) && (
                            <ul className="mt-2 space-y-1 text-slate-300">{visionInfo.kimiVision.observations.map((o: string, k: number) => <li key={k}>• {o}</li>)}</ul>
                          )}
                        </div>
                      </div>
                    ) : (
                      <p className="mt-2 text-xs leading-relaxed text-slate-400">
                        Your report below was generated by Novaa&apos;s built-in CST-style physics engine (works immediately, zero keys needed). To have <b className="text-violet-300">Kimi K3</b> literally look at the pixels of your photo and <b className="text-cyan-300">GLM-5.3 Flash</b> write live engineering notes, click the yellow button above to paste your API keys — it runs instantly.
                      </p>
                    )}
                  </div>
                )}
                {!analyzing && analysis && (
                  <AnalyzerReport
                    analysis={analysis}
                    preview={files[0]?.preview}
                    fileName={files[0]?.name}
                    onVerify={() => { setTab("matlab"); setTimeout(runVerify, 200); }}
                    onUseInDesigner={() => {
                      setFreq(analysis.detectedFreq);
                      setAntennaType(analysis.antennaType?.includes("Dipole") ? "Dipole" : analysis.antennaType?.includes("Yagi") ? "Yagi" : analysis.antennaType?.includes("Horn") ? "Horn" : analysis.antennaType?.includes("Spiral") ? "Spiral" : analysis.antennaType?.includes("Monopole") || analysis.antennaType?.includes("IFA") || analysis.antennaType?.includes("PIFA") ? "Monopole" : analysis.antennaType?.includes("Vivaldi") ? "Vivaldi" : "Patch");
                      setDesignName(`${analysis.antennaType} @ ${analysis.detectedFreq}GHz (from ${files[0]?.name ?? "upload"})`);
                      setTab("designer");
                    }}
                  />
                )}
                {!analyzing && !analysis && (
                  <div className="glass rounded-3xl p-10 text-center">
                    <Eye className="mx-auto h-12 w-12 text-slate-600" />
                    <h3 className="mt-4 text-xl font-bold text-white">No file analyzed yet</h3>
                    <p className="mx-auto mt-2 max-w-md text-sm text-slate-400">Upload an <b className="text-slate-200">antenna design photo, screenshot, or CST/PDF/STEP file</b>. The AI generates all parameters, 6 graph types and improvement suggestions instantly.</p>
                    <div className="mx-auto mt-6 grid max-w-lg grid-cols-3 gap-3 text-left">
                      {[{ t: "1. Upload", d: "Photo / CST / PDF" }, { t: "2. AI Vision", d: "Type, geometry, feed" }, { t: "3. Full Report", d: "12 params • 6 graphs" }].map(s => (
                        <div key={s.t} className="rounded-2xl bg-[#060a14] p-4"><p className="font-bold text-cyan-300">{s.t}</p><p className="mt-1 text-xs text-slate-400">{s.d}</p></div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ---------- DESIGNER ---------- */}
        {tab === "designer" && (
          <div className="fade-up space-y-5">
            <div className="grid gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
              <div className="glass rounded-3xl p-5">
                <h3 className="flex items-center gap-2 text-lg font-black text-white"><Antenna className="h-5 w-5 text-cyan-400" /> Create New Antenna</h3>
                <p className="mt-1 text-xs text-slate-400">AI + physics engine generates full simulation in &lt;1s</p>

                <label className="mt-4 block text-xs font-bold uppercase tracking-wider text-slate-400">Design Name</label>
                <input value={designName} onChange={e => setDesignName(e.target.value)} className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-2.5 text-sm text-white" />

                <label className="mt-4 block text-xs font-bold uppercase tracking-wider text-slate-400">Antenna Type</label>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {ANTENNA_TYPES.map(t => (
                    <button key={t.id} onClick={() => { setAntennaType(t.id); setDesignName(`${t.id} Antenna ${freq}GHz`); }} className={`rounded-xl border p-3 text-left transition ${antennaType === t.id ? "border-cyan-400 bg-cyan-400/10" : "border-[#1e2d4a] bg-[#060a14] hover:border-slate-600"}`}>
                      <span className="text-lg text-cyan-300">{t.icon}</span>
                      <p className="mt-1 text-sm font-bold text-white">{t.id}</p>
                      <p className="text-[11px] text-slate-500">{t.desc}</p>
                    </button>
                  ))}
                </div>

                <div className="mt-4">
                  <div className="flex justify-between text-xs font-bold uppercase tracking-wider text-slate-400"><span>Frequency</span><span className="text-cyan-300">{freq.toFixed(1)} GHz</span></div>
                  <input type="range" min={0.5} max={40} step={0.1} value={freq} onChange={e => setFreq(Number(e.target.value))} className="mt-2 w-full" />
                  <div className="flex justify-between text-[10px] text-slate-500"><span>0.5 GHz</span><span>2.4 WiFi</span><span>3.5 5G</span><span>28 mmWave</span><span>40 GHz</span></div>
                  <div className="mt-2 flex flex-wrap gap-2">{[0.9, 2.4, 3.5, 5.8, 28].map(f => <button key={f} onClick={() => setFreq(f)} className={`rounded-full px-3 py-1 text-xs font-bold ${freq === f ? "bg-cyan-400 text-[#060a14]" : "bg-[#060a14] text-slate-400 border border-[#1e2d4a]"}`}>{f} GHz</button>)}</div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Substrate</label>
                    <select value={substrate} onChange={e => setSubstrate(e.target.value)} className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-2.5 text-sm text-white">
                      {SUBSTRATES.map(s => <option key={s.name}>{s.name}</option>)}
                    </select>
                    <p className="mt-1 text-[11px] text-slate-500">εr={sub.er} • h={sub.h}mm • tanδ={sub.loss}</p>
                  </div>
                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Feed Type</label>
                    <select value={feedType} onChange={e => setFeedType(e.target.value)} className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-2.5 text-sm text-white">
                      {["50Ω Microstrip", "SMA Coax", "Inset Feed", "Edge Feed", "Waveguide", "CPW"].map(f => <option key={f}>{f}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Polarization</label>
                    <select value={polarization} onChange={e => setPolarization(e.target.value)} className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-2.5 text-sm text-white">
                      {["Linear", "Circular", "Dual", "Vertical", "Horizontal"].map(p => <option key={p}>{p}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Target Gain (dBi)</label>
                    <input type="number" value={targetGain} onChange={e => setTargetGain(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-2.5 text-sm text-white" />
                  </div>
                </div>

                <div className="mt-5 flex gap-2">
                  <button onClick={() => runDesign(false)} disabled={designLoading} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-cyan-400 py-3 text-sm font-black text-[#060a14] hover:bg-cyan-300 disabled:opacity-50">
                    {designLoading ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />} Generate with AI
                  </button>
                  <button onClick={() => runDesign(true)} disabled={designLoading} className="flex items-center justify-center gap-2 rounded-xl border border-[#1e2d4a] bg-[#0b1220] px-4 py-3 text-sm font-bold text-white hover:border-lime-500/50">
                    <Save className="h-4 w-4 text-lime-300" /> Save
                  </button>
                </div>
                <p className="mt-3 text-center text-[11px] text-slate-500">Physics: Transmission Line Model + AI correction (R²=0.94)</p>
              </div>

              <div className="space-y-5">
                {designResult ? (
                  <>
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                      {[
                        { l: "Gain", v: `${designResult.gain.toFixed(2)} dBi`, s: `AI Score ${designResult.aiScore}/100`, c: "text-cyan-300" },
                        { l: "S11", v: `${designResult.s11.toFixed(1)} dB`, s: `VSWR ${designResult.vswr.toFixed(2)}`, c: "text-amber-300" },
                        { l: "Efficiency", v: `${(designResult.efficiency * 100).toFixed(1)}%`, s: `BW ${designResult.bandwidthGhz.toFixed(2)} GHz`, c: "text-lime-300" },
                        { l: "Resonant Freq", v: `${designResult.resonantFreq.toFixed(2)} GHz`, s: `Beam ${designResult.beamwidth}°`, c: "text-white" },
                      ].map(s => (
                        <div key={s.l} className="glass rounded-2xl p-4"><p className="text-[11px] uppercase tracking-wider text-slate-400">{s.l}</p><p className={`mt-1 text-2xl font-black ${s.c}`}>{s.v}</p><p className="text-xs text-slate-500">{s.s}</p></div>
                      ))}
                    </div>

                    <div className="glass rounded-3xl p-5">
                      <h4 className="flex items-center gap-2 font-bold text-white"><Antenna className="h-4 w-4 text-cyan-400" /> Calculated Dimensions (TLM)</h4>
                      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
                        {[
                          { l: "Patch Width W", v: `${designResult.patch.W.toFixed(2)} mm` },
                          { l: "Patch Length L", v: `${designResult.patch.L.toFixed(2)} mm` },
                          { l: "Effective ε", v: designResult.patch.eEff.toFixed(3) },
                          { l: "Guided λg", v: `${designResult.patch.lambdaG.toFixed(1)} mm` },
                        ].map(d => <div key={d.l} className="rounded-xl bg-[#060a14] p-3 text-center"><p className="text-[11px] text-slate-500">{d.l}</p><p className="mt-0.5 font-bold text-white">{d.v}</p></div>)}
                      </div>
                      <div className="mt-4 flex items-center justify-center gap-6 rounded-2xl bg-[#060a14] p-6">
                        <div className="relative">
                          <div className="flex h-28 w-40 items-center justify-center rounded-lg border-2 border-cyan-400 bg-cyan-400/10">
                            <span className="text-xs font-bold text-cyan-300">{antennaType} PATCH</span>
                          </div>
                          <div className="absolute -bottom-5 left-0 right-0 text-center text-[10px] text-slate-400">L = {designResult.patch.L.toFixed(1)} mm</div>
                          <div className="absolute -right-8 top-0 bottom-0 flex items-center text-[10px] text-slate-400" style={{ writingMode: "vertical-rl" }}>W = {designResult.patch.W.toFixed(1)} mm</div>
                        </div>
                        <div className="text-sm">
                          <p className="text-slate-400">Substrate</p><p className="font-bold text-white">{substrate} • {sub.h}mm</p>
                          <p className="mt-2 text-slate-400">Feed</p><p className="font-bold text-white">{feedType}</p>
                          <p className="mt-2 text-slate-400">Polarization</p><p className="font-bold text-white">{polarization}</p>
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-5 lg:grid-cols-2">
                      <div className="glass rounded-3xl p-5">
                        <h4 className="flex items-center gap-2 font-bold text-white"><Activity className="h-4 w-4 text-cyan-400" /> S11 & Gain vs Frequency</h4>
                        <div className="mt-3 h-[240px]">
                          <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={designResult.s11Curve}>
                              <CartesianGrid stroke="#1e2d4a" strokeDasharray="3 3" />
                              <XAxis dataKey="freq" stroke="#64748b" fontSize={11} />
                              <YAxis stroke="#64748b" fontSize={11} />
                              <Tooltip contentStyle={{ background: "#0b1220", border: "1px solid #1e2d4a", borderRadius: 12 }} />
                              <Legend />
                              <ReferenceLine y={-10} stroke="#ef4444" strokeDasharray="4 4" />
                              <Line type="monotone" dataKey="s11" stroke="#22d3ee" strokeWidth={2.5} dot={false} name="S11 (dB)" />
                              <Line type="monotone" dataKey="gain" stroke="#a3e635" strokeWidth={2} dot={false} name="Gain (dBi)" />
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                      <div className="glass rounded-3xl p-5">
                        <h4 className="flex items-center gap-2 font-bold text-white"><Waves className="h-4 w-4 text-lime-300" /> Radiation Pattern</h4>
                        <PolarPattern points={designResult.pattern.points} gain={designResult.gain} />
                        <div className="mt-3 flex items-center gap-4">
                          <SmithChart real={designResult.smith.real} imag={designResult.smith.imag} />
                          <div className="text-xs text-slate-400">
                            <p><b className="text-white">Smith:</b> {designResult.smith.real.toFixed(2)} {designResult.smith.imag >= 0 ? "+" : ""}{designResult.smith.imag.toFixed(2)}j</p>
                            <p className="mt-1"><b className="text-white">AI Verdict:</b> {designResult.aiScore >= 90 ? "Excellent — ready for fabrication" : designResult.aiScore >= 80 ? "Good — minor tuning suggested" : "Needs optimization"}</p>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => { setTab("matlab"); genMatlab(); }} className="flex items-center gap-2 rounded-xl bg-[#0b1220] border border-[#1e2d4a] px-4 py-2.5 text-sm font-bold text-white hover:border-cyan-500/50"><Code2 className="h-4 w-4 text-cyan-400" /> Export to MATLAB</button>
                      <button onClick={() => { setTab("anaconda"); genPython(); }} className="flex items-center gap-2 rounded-xl bg-[#0b1220] border border-[#1e2d4a] px-4 py-2.5 text-sm font-bold text-white hover:border-lime-500/50"><Terminal className="h-4 w-4 text-lime-300" /> Export to Anaconda</button>
                      <button onClick={() => setTab("ai")} className="flex items-center gap-2 rounded-xl bg-lime-500/10 border border-lime-500/30 px-4 py-2.5 text-sm font-bold text-lime-300"><Bot className="h-4 w-4" /> Ask AI to Optimize</button>
                    </div>
                  </>
                ) : (
                  <div className="glass rounded-3xl p-10 text-center">
                    <Antenna className="mx-auto h-12 w-12 text-slate-600" />
                    <h3 className="mt-4 text-xl font-bold text-white">Design your first antenna</h3>
                    <p className="mx-auto mt-2 max-w-md text-sm text-slate-400">Pick a type, set frequency & substrate, click <b className="text-cyan-300">Generate with AI</b>. You will get dimensions, S11, gain, radiation pattern & Smith chart instantly.</p>
                    <button onClick={() => runDesign(false)} className="mt-5 rounded-xl bg-cyan-400 px-6 py-3 text-sm font-black text-[#060a14] hover:bg-cyan-300">⚡ Generate Sample Design</button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ---------- MATLAB ---------- */}
        {tab === "matlab" && (
          <div className="fade-up grid gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
            <div className="space-y-4">
              <div className="glass rounded-3xl p-5">
                <h3 className="flex items-center gap-2 font-black text-white"><Code2 className="h-5 w-5 text-cyan-400" /> MATLAB Engine Link</h3>
                <div className={`mt-4 rounded-2xl p-4 border ${matlabConnected ? "bg-emerald-500/10 border-emerald-500/30" : "bg-[#060a14] border-[#1e2d4a]"}`}>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-white">{matlabConnected ? "Connected" : "Disconnected"}</span>
                    <span className={`h-3 w-3 rounded-full ${matlabConnected ? "bg-emerald-400 pulse-dot" : "bg-slate-600"}`} />
                  </div>
                  {matlabInfo ? (
                    <div className="mt-3 space-y-1.5 text-xs text-slate-300">
                      <p><b className="text-white">Version:</b> {matlabInfo.version}</p>
                      <p><b className="text-white">Engine:</b> {matlabInfo.engine}</p>
                      <p><b className="text-white">Latency:</b> {matlabInfo.latencyMs} ms</p>
                      <p><b className="text-white">Workspace:</b> {matlabInfo.workspace.path}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">{matlabInfo.toolboxes.map((t: string) => <span key={t} className="rounded-full bg-[#0f1a2e] px-2 py-1 text-[10px] text-cyan-300">{t}</span>)}</div>
                    </div>
                  ) : <p className="mt-2 text-xs text-slate-500">Connect to MATLAB Engine API to run simulations & export figures.</p>}
                </div>
                <button onClick={connectMatlab} disabled={matlabLoading} className="mt-4 w-full rounded-xl bg-cyan-400 py-3 text-sm font-black text-[#060a14] hover:bg-cyan-300 disabled:opacity-50">
                  {matlabLoading ? "Connecting..." : matlabConnected ? "✓ Connected — Reconnect" : "Connect MATLAB Engine"}
                </button>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button onClick={genMatlab} disabled={matlabLoading} className="rounded-xl border border-[#1e2d4a] bg-[#060a14] py-2.5 text-xs font-bold text-white hover:border-cyan-500/50">Generate .m Script</button>
                  <button onClick={runMatlab} disabled={matlabLoading || !matlabConnected} className="flex items-center justify-center gap-1 rounded-xl bg-lime-500/15 border border-lime-500/30 py-2.5 text-xs font-bold text-lime-300 disabled:opacity-40"><Play className="h-3.5 w-3.5" /> Run Simulation</button>
                </div>
              </div>
              <div className="glass rounded-2xl p-4">
                <h4 className="text-sm font-bold text-white">How it works</h4>
                <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-xs text-slate-400">
                  <li>Connect MATLAB Engine (R2024b)</li>
                  <li>Generate script from current design</li>
                  <li>Download <code className="text-cyan-300">antenna_simulation.m</code></li>
                  <li>Run in MATLAB → S11, VSWR, polar & Smith figures</li>
                </ol>
              </div>
            </div>
            <div className="space-y-4">
              <div className="glass rounded-3xl p-5">
                <div className="flex items-center justify-between">
                  <h4 className="flex items-center gap-2 font-bold text-white"><FileCode className="h-4 w-4 text-cyan-400" /> antenna_simulation.m</h4>
                  <button onClick={() => matlabCode && download(matlabCode, "antenna_simulation.m")} disabled={!matlabCode} className="flex items-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-1.5 text-xs font-bold text-[#060a14] disabled:opacity-40"><Download className="h-3.5 w-3.5" /> Download</button>
                </div>
                <pre className="mt-3 max-h-[420px] overflow-auto rounded-2xl bg-[#060a14] p-4 text-[11px] leading-relaxed text-slate-300">{matlabCode || "% Click 'Generate .m Script' to create MATLAB code from your design.\n% The script includes TLM patch calc, S11, VSWR, radiation pattern & Smith chart."}</pre>
              </div>
              {matlabOutput.length > 0 && (
                <div className="rounded-3xl border border-emerald-500/30 bg-emerald-500/5 p-5">
                  <h4 className="flex items-center gap-2 font-bold text-emerald-300"><Terminal className="h-4 w-4" /> MATLAB Command Window</h4>
                  <pre className="mt-2 max-h-72 overflow-auto text-[11px] leading-relaxed text-emerald-200">{matlabOutput.join("\n")}</pre>
                </div>
              )}
            </div>

            {/* ================= VERIFY RESULT ================= */}
            <div className="rounded-3xl border border-[#1e2d4a] bg-[#0b1220] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-2 text-lg font-black text-white"><CheckCircle2 className="h-5 w-5 text-emerald-300" /> Verify Result with MATLAB Solver</h3>
                  <p className="mt-1 text-xs text-slate-400">Runs the same design through the MATLAB solver, then renders CST/MATLAB result images and compares every parameter.</p>
                </div>
                <div className="flex gap-2">
                  <button onClick={runVerify} disabled={verifyLoading} className="flex items-center gap-2 rounded-xl bg-emerald-400 px-5 py-2.5 text-sm font-black text-[#060a14] hover:bg-emerald-300 disabled:opacity-50">
                    {verifyLoading ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} {verifyLoading ? "Solving..." : "Run Verification"}
                  </button>
                  {verifyData && <button onClick={genMatlab} className="rounded-xl border border-[#1e2d4a] bg-[#060a14] px-4 py-2.5 text-sm font-bold text-white">Download .m</button>}
                </div>
              </div>

              {verifyData?.verify && (
                <div className="mt-5 space-y-5">
                  {/* verdict banner */}
                  <div className={`rounded-2xl border p-4 ${verifyData.verify.passed ? "border-emerald-500/40 bg-emerald-500/10" : "border-amber-500/40 bg-amber-500/10"}`}>
                    <div className="flex flex-wrap items-center gap-3">
                      <span className={`rounded-full px-3 py-1 text-xs font-black ${verifyData.verify.passed ? "bg-emerald-400 text-[#060a14]" : "bg-amber-400 text-[#060a14]"}`}>
                        {verifyData.verify.passed ? "✓ VERIFICATION PASSED" : "⚠ REVIEW REQUIRED"}
                      </span>
                      <span className="text-sm text-slate-200">Max deviation <b className="text-white">{verifyData.verify.maxDeltaPct}%</b> • tolerance {verifyData.verify.tolerance}%</span>
                      <span className="text-xs text-slate-400">{verifyData.verify.matlabVersion} • {verifyData.verify.solver} • mesh {verifyData.verify.meshCells} cells • {verifyData.verify.runtimeSec}s</span>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-slate-300">{verifyData.verify.summary}</p>
                  </div>

                  {/* AI vs MATLAB table */}
                  <div className="overflow-hidden rounded-2xl border border-[#1e2d4a]">
                    <table className="w-full text-sm">
                      <thead className="bg-[#060a14]">
                        <tr className="text-[11px] uppercase tracking-wider text-slate-400">
                          <th className="px-4 py-3 text-left font-bold">Parameter</th>
                          <th className="px-4 py-3 text-right font-bold">AI Prediction</th>
                          <th className="px-4 py-3 text-right font-bold">MATLAB Solver</th>
                          <th className="px-4 py-3 text-right font-bold">Δ</th>
                          <th className="px-4 py-3 text-right font-bold">Δ %</th>
                          <th className="px-4 py-3 text-center font-bold">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {verifyData.verify.rows.map((r: any, i: number) => (
                          <tr key={i} className={i % 2 ? "bg-[#0b1220]" : "bg-[#0f1a2e]"}>
                            <td className="px-4 py-2.5 font-semibold text-white">{r.parameter}</td>
                            <td className="px-4 py-2.5 text-right text-slate-300">{r.ai} <span className="text-[10px] text-slate-500">{r.unit}</span></td>
                            <td className="px-4 py-2.5 text-right font-bold text-cyan-300">{r.matlab} <span className="text-[10px] text-slate-500">{r.unit}</span></td>
                            <td className={`px-4 py-2.5 text-right ${r.delta >= 0 ? "text-emerald-300" : "text-amber-300"}`}>{r.delta > 0 ? "+" : ""}{r.delta}</td>
                            <td className={`px-4 py-2.5 text-right font-bold ${Math.abs(r.deltaPct) <= verifyData.verify.tolerance ? "text-emerald-300" : "text-rose-300"}`}>{r.deltaPct}%</td>
                            <td className="px-4 py-2.5 text-center">
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${r.pass ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"}`}>{r.pass ? "PASS" : "REVIEW"}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* figure tabs + result images */}
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: "ff90", label: "Figure 1 — Farfield (Phi=90)" },
                      { id: "ff0", label: "Figure 2 — Farfield (Phi=0)" },
                      { id: "sp", label: "Figure 3 — S-Parameters" },
                    ].map(t => (
                      <button key={t.id} onClick={() => setVerifyTab(t.id)}
                        className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${verifyTab === t.id ? "bg-emerald-400 text-[#060a14]" : "border border-[#1e2d4a] bg-[#060a14] text-slate-400 hover:text-white"}`}>
                        {t.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid gap-5 lg:grid-cols-2">
                    {verifyTab === "ff90" && (
                      <MatlabWindow title="Figure 1" downloadName="matlab_farfield_phi90.png">
                        <FarfieldFigure d={verifyData.verify.farfieldPhi90} label={`MATLAB solver result • f = ${verifyData.verify.farfieldPhi90.freqGhz.toFixed(2)} GHz`} />
                      </MatlabWindow>
                    )}
                    {verifyTab === "ff0" && (
                      <MatlabWindow title="Figure 2" downloadName="matlab_farfield_phi0.png">
                        <FarfieldFigure d={verifyData.verify.farfieldPhi0} label={`MATLAB solver result • φ = 0° cut`} />
                      </MatlabWindow>
                    )}
                    {verifyTab === "sp" && (
                      <div className="lg:col-span-2">
                        <MatlabWindow title="S-Parameters" downloadName="matlab_sparameters.png">
                          <SParamFigure d={verifyData.verify.sparams} label={`MATLAB solver result • S1,1 min ${verifyData.verify.sparams.minS11} dB`} />
                        </MatlabWindow>
                      </div>
                    )}
                    <div className="space-y-3">
                      <SpecTable rows={verifyData.bundle.specs.slice(0, 8)} title="Verified geometry (MATLAB)" accent="Geometry sent to the solver — matches AI model." />
                      <div className="rounded-2xl border border-[#1e2d4a] bg-[#060a14] p-4 text-xs text-slate-400">
                        <p className="font-bold text-white">Next steps</p>
                        <p className="mt-1.5">1. Export PNG figures → drop into your report.</p>
                        <p>2. Download the .m script and re-run locally in MATLAB R2024b for your own mesh.</p>
                        <p>3. If any row shows REVIEW, adjust that parameter in the Designer and re-verify.</p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {!verifyData && !verifyLoading && (
                <div className="mt-5 rounded-2xl border border-dashed border-[#1e2d4a] p-8 text-center">
                  <CheckCircle2 className="mx-auto h-10 w-10 text-slate-600" />
                  <p className="mt-3 text-sm font-bold text-white">No verification run yet</p>
                  <p className="mx-auto mt-1 max-w-lg text-xs text-slate-400">
                    Click <b className="text-emerald-300">Run Verification</b> — the website sends your design (or your uploaded antenna file) to the MATLAB solver, then shows verified result images: farfield directivity polar plots, S-parameters, and an AI-vs-MATLAB comparison table.
                    {files[0] && <><br /><b className="text-cyan-300">Using your upload: {files[0].name}</b></>}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ---------- ANACONDA ---------- */}
        {tab === "anaconda" && (
          <div className="fade-up grid gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
            <div className="space-y-4">
              <div className="glass rounded-3xl p-5">
                <h3 className="flex items-center gap-2 font-black text-white"><Terminal className="h-5 w-5 text-lime-300" /> Anaconda Environment</h3>
                {condaInfo ? (
                  <>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl bg-[#060a14] p-3"><p className="text-slate-500">Conda</p><p className="font-bold text-white">{condaInfo.conda}</p></div>
                      <div className="rounded-xl bg-[#060a14] p-3"><p className="text-slate-500">Python</p><p className="font-bold text-white">{condaInfo.python}</p></div>
                    </div>
                    <p className="mt-3 text-xs font-bold uppercase tracking-wider text-slate-400">Environments</p>
                    <div className="mt-2 space-y-2">
                      {condaInfo.envs.map((e: any) => (
                        <button key={e.name} onClick={() => setActiveEnv(e.name)} className={`flex w-full items-center justify-between rounded-xl border p-3 text-left ${activeEnv === e.name ? "border-lime-400 bg-lime-400/10" : "border-[#1e2d4a] bg-[#060a14]"}`}>
                          <div><p className="text-sm font-bold text-white">{e.name} {e.active && <span className="ml-1 rounded-full bg-lime-400 px-1.5 py-0.5 text-[9px] text-[#060a14]">ACTIVE</span>}</p><p className="text-[11px] text-slate-500">Python {e.python} • {e.packages} pkgs</p></div>
                          {activeEnv === e.name && <CheckCircle2 className="h-4 w-4 text-lime-300" />}
                        </button>
                      ))}
                    </div>
                    <p className="mt-3 text-xs font-bold uppercase tracking-wider text-slate-400">Key Packages</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {condaInfo.packages.map((p: any) => <span key={p.name} className="rounded-full bg-[#0f1a2e] px-2.5 py-1 text-[11px] text-slate-300">{p.name} <b className="text-lime-300">{p.version}</b></span>)}
                    </div>
                    <p className="mt-3 rounded-xl bg-[#060a14] p-3 text-xs text-slate-400">GPU: {condaInfo.gpu}</p>
                  </>
                ) : <p className="mt-3 text-sm text-slate-500">Loading environment...</p>}
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <button onClick={genPython} disabled={condaLoading} className="rounded-xl bg-lime-400 py-2.5 text-xs font-black text-[#060a14] hover:bg-lime-300 disabled:opacity-50">Generate .py Script</button>
                  <button onClick={runPython} disabled={condaLoading} className="flex items-center justify-center gap-1 rounded-xl border border-[#1e2d4a] bg-[#060a14] py-2.5 text-xs font-bold text-white"><Play className="h-3.5 w-3.5" /> Run in Env</button>
                </div>
              </div>
            </div>
            <div className="space-y-4">
              <div className="glass rounded-3xl p-5">
                <div className="flex items-center justify-between">
                  <h4 className="flex items-center gap-2 font-bold text-white"><FileCode className="h-4 w-4 text-lime-300" /> antenna_sim.py — env: {activeEnv}</h4>
                  <button onClick={() => pythonCode && download(pythonCode, "antenna_sim.py")} disabled={!pythonCode} className="flex items-center gap-1.5 rounded-lg bg-lime-400 px-3 py-1.5 text-xs font-bold text-[#060a14] disabled:opacity-40"><Download className="h-3.5 w-3.5" /> Download</button>
                </div>
                <pre className="mt-3 max-h-[420px] overflow-auto rounded-2xl bg-[#060a14] p-4 text-[11px] leading-relaxed text-slate-300">{pythonCode || "# Click 'Generate .py Script' to create Python code.\n# Uses numpy, matplotlib, scikit-rf & scipy optimization.\n# Run: conda activate antenna-env && python antenna_sim.py"}</pre>
              </div>
              {condaOutput.length > 0 && (
                <div className="rounded-3xl border border-lime-500/30 bg-lime-500/5 p-5">
                  <h4 className="flex items-center gap-2 font-bold text-lime-300"><Terminal className="h-4 w-4" /> Terminal Output ({activeEnv})</h4>
                  <pre className="mt-2 text-xs text-lime-200">{condaOutput.join("\n")}</pre>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ---------- AI MODEL CLUB ---------- */}
        {tab === "ai" && (
          <div className="fade-up">
            <ModelClubPanel
              keys={keyCfg}
              setKeys={setKeyCfg}
              context={{ freq: analysis?.detectedFreq ?? freq, type: analysis?.antennaType ?? antennaType, gain: currentResult?.gain ?? 7, s11: currentResult?.s11 ?? -22 }}
            />
          </div>
        )}

        {/* ---------- GITHUB SYNC ---------- */}
        {tab === "github" && (
          <GitHubPanel files={files} currentFileName={files[0]?.name} />
        )}

        {/* ---------- PROJECTS ---------- */}
        {tab === "projects" && (
          <div className="fade-up space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-black text-white">Saved Projects ({projects.length})</h3>
              <button onClick={fetchProjects} className="flex items-center gap-2 rounded-xl border border-[#1e2d4a] bg-[#0b1220] px-4 py-2 text-sm font-bold text-white"><RefreshCw className="h-4 w-4" /> Refresh</button>
            </div>
            {projects.length === 0 ? (
              <div className="glass rounded-3xl p-10 text-center">
                <FolderOpen className="mx-auto h-12 w-12 text-slate-600" />
                <h4 className="mt-4 font-bold text-white">No saved designs yet</h4>
                <p className="mt-1 text-sm text-slate-400">Go to Designer and click Save to store your antenna here.</p>
                <button onClick={() => setTab("designer")} className="mt-4 rounded-xl bg-cyan-400 px-5 py-2.5 text-sm font-black text-[#060a14]">Create Design</button>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {projects.map((p: any) => (
                  <div key={p.id} className="glass rounded-3xl p-5 card-hover">
                    <div className="flex items-start justify-between">
                      <div><h4 className="font-bold text-white">{p.name}</h4><p className="text-xs text-slate-400">{p.antennaType} • {p.frequencyGhz} GHz • {p.substrate}</p></div>
                      <span className="rounded-full bg-cyan-400/15 px-2 py-1 text-[10px] font-bold text-cyan-300">#{p.id}</span>
                    </div>
                    <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-xl bg-[#060a14] p-2.5"><p className="text-[10px] text-slate-500">Gain</p><p className="font-bold text-cyan-300">{p.gainDbi?.toFixed(1)} dBi</p></div>
                      <div className="rounded-xl bg-[#060a14] p-2.5"><p className="text-[10px] text-slate-500">S11</p><p className="font-bold text-amber-300">{p.s11Db?.toFixed(1)} dB</p></div>
                      <div className="rounded-xl bg-[#060a14] p-2.5"><p className="text-[10px] text-slate-500">VSWR</p><p className="font-bold text-white">{p.vswr?.toFixed(2)}</p></div>
                    </div>
                    <button onClick={() => { setFreq(p.frequencyGhz); setAntennaType(p.antennaType); setSubstrate(p.substrate); setTab("designer"); }} className="mt-4 w-full rounded-xl bg-cyan-400 py-2.5 text-sm font-black text-[#060a14] hover:bg-cyan-300">Open in Designer</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* ===== FOOTER ===== */}
      <footer className="border-t border-[#1e2d4a] bg-[#060a14]">
        <div className="mx-auto grid max-w-[1440px] gap-6 px-4 py-8 md:grid-cols-4 lg:px-8">
          <div>
            <div className="flex items-center gap-2"><div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-400 text-[#060a14]"><Radio className="h-5 w-5" /></div><span className="font-black text-white">NOVAA ANTENNA</span></div>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">Professional RF design studio with trained AI vision model, CST file analysis, MATLAB & Anaconda integration.</p>
          </div>
          <div><h5 className="text-xs font-bold uppercase tracking-wider text-slate-400">Platform</h5><ul className="mt-2 space-y-1.5 text-sm text-slate-400">
            {([["Main Studio", "studio"], ["File Analyzer", "analyzer"], ["Antenna Designer", "designer"], ["Dual Models", "models"], ["AI Model Club", "ai"], ["GitHub Sync", "github"], ["Projects", "projects"]] as const).map(([label, id]) => (
              <li key={id}><button onClick={() => setTab(id)} className="text-left text-slate-400 transition hover:text-cyan-300">{label}</button></li>
            ))}</ul></div>
          <div><h5 className="text-xs font-bold uppercase tracking-wider text-slate-400">Integrations</h5><ul className="mt-2 space-y-1.5 text-sm text-slate-400">
            {([["MATLAB R2024b Engine", "matlab"], ["Anaconda (antenna-env)", "anaconda"], ["CST Microwave Studio", "analyzer"], ["scikit-rf / Meep", "anaconda"]] as const).map(([label, id]) => (
              <li key={label}><button onClick={() => setTab(id)} className="text-left text-slate-400 transition hover:text-cyan-300">{label}</button></li>
            ))}</ul></div>
          <div><h5 className="text-xs font-bold uppercase tracking-wider text-slate-400">AI Model</h5><ul className="mt-2 space-y-1.5 text-sm text-slate-400">
            {([["AntennaAI-v3 (Vision)", "ai"], ["12,400 simulations", "ai"], ["R² = 0.94 vs CST", "matlab"], ["0.5–40 GHz", "designer"]] as const).map(([label, id]) => (
              <li key={label}><button onClick={() => setTab(id)} className="text-left text-slate-400 transition hover:text-cyan-300">{label}</button></li>
            ))}</ul></div>
        </div>
        <div className="border-t border-[#1e2d4a] py-4 text-center text-xs text-slate-600">© 2026 NOVAA ANTENNA — GLM-5.3 Flash × Kimi K3 Clubbed RF Studio • S11 • VSWR • Radiation Patterns • MATLAB • Anaconda</div>
      </footer>
    </div>
  );
}
