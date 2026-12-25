"use client";

import { useEffect, useState } from "react";
import {
  GitBranch, Play, RefreshCw, Download, CheckCircle2, AlertTriangle, Terminal,
  Zap, Antenna, PlugZap, Eye, ExternalLink, Code2, UploadCloud, Waves, Cpu, FolderOpen, FileCode, Image as ImageIcon,
} from "lucide-react";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine, Legend,
} from "recharts";
import { MatlabWindow, SParamFigure, FarfieldFigure } from "./CSTFigures";
import type { FarfieldData, SParamData } from "@/lib/matlabStyle";
import {
  bridgeGet, bridgePost, buildMatlabFromTouchstone, buildMatlabFromCST,
  buildAntennaToolboxScript, DEFAULT_BRIDGE_URL,
} from "@/lib/bridgeClient";

type SyncedFile = {
  path: string; fullPathInRepo: string; kind: string; size: number;
  content?: string; rawUrl?: string; dataUrl?: string; touchstone?: any;
};
type OptionBData = {
  owner: string; repo: string; fullName: string; repoUrl: string; branch: string; allBranches: string[];
  folder: string; commitSha: string; commitUrl: string;
  allFiles: { path: string; size: number; kind: string }[];
  matlabFiles: SyncedFile[]; touchstoneFiles: SyncedFile[]; cstFiles: SyncedFile[];
  pythonFiles: SyncedFile[]; imageFiles: SyncedFile[]; codeFiles: SyncedFile[];
  note: string; syncedAt: string;
};

function toSParamData(s11: { freq: number; s11: number }[], s22?: { freq: number; s11: number }[]): SParamData {
  const freqs = s11.map(p => p.freq);
  const vals = s11.map(p => p.s11);
  const minS11 = vals.length ? Math.min(...vals) : -20;
  const minS22 = s22 && s22.length ? Math.min(...s22.map(p => p.s11)) : -20;
  const fStart = freqs[0] ?? 0, fStop = freqs[freqs.length - 1] ?? 10;
  const align = (arr?: { freq: number; s11: number }[]) => freqs.map((_, i) => {
    if (!arr || !arr.length) return -1;
    const idx = Math.min(arr.length - 1, Math.round((i / Math.max(1, freqs.length - 1)) * (arr.length - 1)));
    return arr[idx].s11;
  });
  return {
    freqs, fStart, fStop, resonance1: freqs[vals.indexOf(minS11)] || fStart, resonance2: fStop,
    minS11, minS22,
    curves: [
      { name: "S1,1", color: "#0000cc", plotted: true, values: vals },
      { name: "S2,1", color: "#008a00", plotted: false, values: freqs.map(() => -25) },
      { name: "S1,2", color: "#0000cc", plotted: false, values: freqs.map(() => -25) },
      { name: "S2,2", color: "#e88a00", plotted: Boolean(s22 && s22.length), values: align(s22) },
    ],
  };
}

function toFarfieldData(points: { theta: number; db: number }[], f0: number): FarfieldData {
  let maxDb = -999, maxTh = 0;
  for (const p of points) if (p.db > maxDb) { maxDb = p.db; maxTh = p.theta; }
  // 3 dB width approximation near max angle
  let w3 = 45;
  const near = points.filter(p => {
    const d = Math.abs(((p.theta - maxTh + 540) % 360) - 180);
    return d < 60 && p.db >= maxDb - 3;
  });
  if (near.length >= 2) w3 = Math.max(2, near[near.length - 1].theta - near[0].theta);
  const sideDb = points.filter(p => Math.abs(((p.theta - maxTh + 540) % 360) - 180) > w3);
  const sll = sideDb.length ? Math.max(...sideDb.map(p => p.db)) : maxDb - 20;
  return {
    phi: 90, freqGhz: f0, quantity: "Directivity", port: "Port 1",
    points: points.map(p => ({ theta: p.theta, db: p.db })),
    mainLobeDb: maxDb, mainLobeDir: maxTh, beamwidth: Math.min(350, w3), sideLobe: Number((sll - maxDb).toFixed(1)),
  };
}

export function OptionBMainStudio({
  seedScript, onConsumeSeed, analysis, designResult, syncedData, onSynced,
}: {
  seedScript?: string; onConsumeSeed?: () => void;
  analysis: any; designResult: any;
  syncedData: OptionBData | null; onSynced: (d: OptionBData) => void;
}) {
  // ---------- GitHub Option B ----------
  const [repoInput, setRepoInput] = useState("");
  const [branchInput, setBranchInput] = useState("auto");
  const [folderInput, setFolderInput] = useState("");
  const [ghTokenInput, setGhTokenInput] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [selectedBranch, setSelectedBranch] = useState("");
  const [viewCodeFile, setViewCodeFile] = useState<SyncedFile | null>(null);
  const [activeS1p, setActiveS1p] = useState<SyncedFile | null>(null);

  // ---------- Bridge (MATLAB + CST) ----------
  const [bridgeUrl, setBridgeUrl] = useState(DEFAULT_BRIDGE_URL);
  const [bridgeHealth, setBridgeHealth] = useState<any>(null);
  const [bridgeErr, setBridgeErr] = useState<string | null>(null);
  const [bridgeChecking, setBridgeChecking] = useState(false);

  // MATLAB
  const [matlabState, setMatlabState] = useState<"off" | "connecting" | "on">("off");
  const [matlabVer, setMatlabVer] = useState("");
  const [matlabMethod, setMatlabMethod] = useState("");
  const [mCode, setMCode] = useState("");
  const [runningMatlab, setRunningMatlab] = useState(false);
  const [mOut, setMOut] = useState<string | null>(null);
  const [mImages, setMImages] = useState<string[]>([]);
  const [mJobDir, setMJobDir] = useState("");

  // CST
  const [cstState, setCstState] = useState<"off" | "connecting" | "on">("off");
  const [cstMethod, setCstMethod] = useState("");
  const [cstVersion, setCstVersion] = useState("");
  const [runningCst, setRunningCst] = useState(false);
  const [cstRes, setCstRes] = useState<any>(null);
  const [cstTab, setCstTab] = useState<"s11" | "farfield" | "log">("s11");
  const [selectedCstRepoFile, setSelectedCstRepoFile] = useState("");

  // CST geometry defaults pre-filled to user's cross-patch reference
  const [cstF0, setCstF0] = useState(4.8);
  const [cstEr, setCstEr] = useState(2.2);
  const [cstTanD, setCstTanD] = useState(0.0007);
  const [cstH, setCstH] = useState(1.5);
  const [cstPW, setCstPW] = useState(68);
  const [cstPL, setCstPL] = useState(68);
  const [cstGW, setCstGW] = useState(90);
  const [cstShape, setCstShape] = useState("cross");
  const [cstDual, setCstDual] = useState(true);

  // Restore main GitHub repo saved in DB on mount
  useEffect(() => {
    fetch("/api/github/sync").then(r => r.json()).then(d => {
      if (d.main) {
        setRepoInput(`https://github.com/${d.main.githubRepo}`);
        setBranchInput(d.main.githubBranch || "auto");
      }
    }).catch(() => {});
    Promise.resolve().then(() => {
      const savedB = typeof window !== "undefined" ? localStorage.getItem("aneean_bridge_url") : null;
      if (savedB) setBridgeUrl(savedB);
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await Promise.resolve();
      if (cancelled || !seedScript) return;
      setMCode(seedScript);
      if (onConsumeSeed) onConsumeSeed();
    })();
    return () => { cancelled = true; };
  }, [seedScript, onConsumeSeed]);

  // Default MATLAB script from design/analysis
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await Promise.resolve();
      if (cancelled) return;
      if (!mCode && (designResult || analysis)) {
        const f = analysis?.detectedFreq || designResult?.resonantFreq || 4.8;
        const pw = analysis?.geometry?.patchW || 29;
        const pl = analysis?.geometry?.patchL || 30;
        const er = analysis?.geometry?.erGuess || 4.4;
        setMCode(buildAntennaToolboxScript(f, er, 1.5, pl, pw));
      }
      if (!mCode) {
        setMCode(buildAntennaToolboxScript(cstF0, cstEr, cstH, cstPL, cstPW));
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [designResult, analysis]);

  const syncOptionB = async (branchOverride?: string) => {
    setSyncing(true); setSyncError(null);
    try {
      const r = await fetch("/api/github/sync", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repoInput, branchInput: branchOverride || branchInput,
          folderInput, token: ghTokenInput || undefined,
        }),
      });
      const d = await r.json();
      if (!d.ok) {
        setSyncError(d.error || "Could not sync from GitHub.");
      } else {
        onSynced(d.data);
        setSelectedBranch(d.data.branch);
        if (d.data.matlabFiles.length) {
          setMCode(d.data.matlabFiles[0].content || "");
        }
        if (d.data.cstFiles.length && !selectedCstRepoFile) {
          setSelectedCstRepoFile(d.data.cstFiles[0].rawUrl || "");
        }
        if (d.data.touchstoneFiles.length) {
          const tsf = d.data.touchstoneFiles[0];
          setActiveS1p(tsf);
        }
        if (ghTokenInput) setGhTokenInput("");
      }
    } catch (e) { setSyncError(e instanceof Error ? e.message : String(e)); }
    setSyncing(false);
  };

  // Push back to the synced Option B GitHub branch
  const [pushingBack, setPushingBack] = useState(false);
  const [pushMsg, setPushMsg] = useState<string | null>(null);
  const pushBackToOptionB = async () => {
    if (!syncedData) return;
    setPushingBack(true); setPushMsg(null);
    try {
      // Use saved synced token cookie if present; otherwise require ghTokenInput or connect in sync
      const r = await fetch("/api/github", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "push", repo: syncedData.fullName, branch: syncedData.branch, modelMode: "option-b-main",
          analysis, design: designResult,
        }),
      });
      const d = await r.json();
      if (d.ok) setPushMsg(`✓ Pushed ${d.fileCount} files to ${d.repo}@${d.branch}`);
      else setPushMsg("Push needs your GitHub PAT — paste your PAT in the Token box below and click 'Connect GitHub & Load Option B' once more (private push uses GitHub cookie). " + (d.error || ""));
    } catch (e) { setPushMsg(String(e)); }
    setPushingBack(false);
  };

  // ---------- Bridge / MATLAB functions ----------
  const saveBridgeUrl = (u: string) => {
    setBridgeUrl(u);
    try { localStorage.setItem("aneean_bridge_url", u); } catch {}
  };

  const checkBridge = async (quiet = false) => {
    if (!quiet) { setBridgeChecking(true); setBridgeErr(null); }
    try {
      const h = await bridgeGet(bridgeUrl, "/health", 6000);
      if (h && h.realBridge) {
        setBridgeHealth(h);
        setBridgeErr(null);
        return h;
      }
      setBridgeHealth(null);
      if (!quiet) setBridgeErr("Reached the address, but this is not the NOVAA bridge. Run aneean_bridge.py on your PC.");
      return null;
    } catch {
      setBridgeHealth(null);
      if (!quiet) setBridgeErr(`No bridge responding at ${bridgeUrl}. Start the bridge on the PC that has MATLAB/CST installed (button below to download it).`);
      return null;
    } finally { setBridgeChecking(false); }
  };

  useEffect(() => {
    // Auto-probe bridge on mount quietly so real PC MATLAB/CST shows as connected automatically
    (async () => { await Promise.resolve(); await checkBridge(true); })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Keep quietly re-checking until THIS visitor's own-PC bridge comes online,
    // so their MATLAB/CST connect by themselves a few seconds after they start
    // the bridge - no page refresh, no button clicking needed.
    if (bridgeHealth?.realBridge) return;
    const id = setInterval(() => {
      void (async () => { await Promise.resolve(); await checkBridge(true); })();
    }, 6000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridgeHealth, bridgeUrl]);

  const connectMATLAB = async () => {
    setMatlabState("connecting");
    try {
      let h = bridgeHealth;
      if (!h || !h.realBridge) h = await checkBridge(true);
      if (!h) { setBridgeErr(`Bridge not reachable at ${bridgeUrl}. Start aneean_bridge.py on your PC first.`); setMatlabState("off"); return; }
      const r = await bridgePost(bridgeUrl, "/matlab/connect", {}, 210000);
      if (r.ok && r.real) {
        setMatlabState("on"); setMatlabVer(r.version || ""); setMatlabMethod(r.method || "");
        if (r.note) setMOut(r.note);
      } else {
        setMatlabState("off");
        setMOut("MATLAB connection failed: " + (r.error || "Unknown error"));
      }
    } catch (e) {
      setMatlabState("off");
      setMOut("Bridge connection error: " + (e instanceof Error ? e.message : String(e)));
    }
  };

  const runInMatlab = async (customCode?: string) => {
    const code = customCode || mCode;
    setRunningMatlab(true); setMOut("Running in real MATLAB on your PC... Please wait (MATLAB can take 20–90s to start).");
    try {
      const r = await bridgePost(bridgeUrl, "/matlab/run", { code, timeoutSec: 280 }, 320000);
      if (r.output) setMOut(r.output);
      else setMOut(r.error || "MATLAB returned no text.");
      setMImages(Array.isArray(r.images) ? r.images : []);
      if (r.jobDir) setMJobDir(r.jobDir);
      if (r.error && !r.output) setMOut("MATLAB Error: " + r.error);
    } catch (e) {
      setMOut("Could not reach MATLAB bridge at " + bridgeUrl + ": " + (e instanceof Error ? e.message : String(e)) + "\nMake sure the NOVAA bridge window is running on this PC.");
    }
    setRunningMatlab(false);
  };

  // ---------- CST functions ----------
  const connectCST = async () => {
    setCstState("connecting");
    try {
      let h = bridgeHealth;
      if (!h || !h.realBridge) h = await checkBridge(true);
      if (!h) { setCstState("off"); return; }
      const r = await bridgePost(bridgeUrl, "/cst/connect", {}, 180000);
      if (r.ok && r.real) {
        setCstState("on"); setCstMethod(r.method || ""); setCstVersion(r.version || "");
      } else {
        setCstState("off");
        setCstRes({ error: r.error || "Could not connect to CST Studio Suite on bridge PC." });
      }
    } catch (e) {
      setCstState("off");
      setCstRes({ error: String(e) });
    }
  };

  const runCST = async (existingUrl?: string) => {
    setRunningCst(true);
    setCstRes({ running: true });
    try {
      let h = bridgeHealth;
      if (!h || !h.realBridge) h = await checkBridge(true);
      if (!h) {
        setCstRes({ error: "MATLAB/CST bridge is not running at " + bridgeUrl + ". Start aneean_bridge.py on the PC with CST Studio Suite." });
        setRunningCst(false);
        return;
      }
      const payload = existingUrl
        ? { mode: "existing", cstUrl: existingUrl, f0Ghz: cstF0 }
        : {
            mode: "build", f0Ghz: cstF0, er: cstEr, tanDelta: cstTanD, hMm: cstH,
            patchW: cstPW, patchL: cstPL, groundW: cstGW, groundL: cstGW,
            shape: cstShape, dualPol: cstDual,
          };
      const r = await bridgePost(bridgeUrl, "/cst/run", payload, 920000);
      setCstRes(r);
      if (r.ok && r.s11 && r.s11.length) setCstTab("s11");
      else if (r.farfield && r.farfield.length) setCstTab("farfield");
      else setCstTab("log");
      if (r.ok) setCstState("on");
    } catch (e) {
      setCstRes({ error: "CST bridge call failed: " + (e instanceof Error ? e.message : String(e)) });
    }
    setRunningCst(false);
  };

  // Plot CST result inside real MATLAB
  const plotCSTinMATLAB = async () => {
    if (!cstRes || !cstRes.s11) return;
    const script = buildMatlabFromCST(cstRes.s11, cstRes.farfield || [], cstF0);
    setMCode(script);
    await runInMatlab(script);
  };

  const downloadDataUrl = (dataUrl: string, filename: string) => {
    const a = document.createElement("a"); a.href = dataUrl; a.download = filename; a.click();
  };

  const showToastStatusColor = (on: boolean, loading: boolean) => loading ? "bg-amber-400" : on ? "bg-emerald-400" : "bg-slate-600";

  return (
    <div className="fade-up space-y-6">
      {/* ================= TOP PROJECT HEADER ================= */}
      <div className="rounded-3xl border border-cyan-500/30 bg-gradient-to-r from-cyan-500/10 via-[#0b1220] to-emerald-500/10 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="rounded-full bg-cyan-400/15 px-3 py-1 text-xs font-black uppercase tracking-wider text-cyan-300">
              ONE MAIN PROJECT — NOVAA STUDIO
            </span>
            <h2 className="mt-2 text-2xl font-black text-white lg:text-3xl">
              Your Option B Project, Connected Directly to GitHub, MATLAB & CST Studio
            </h2>
            <p className="mt-1 max-w-3xl text-sm text-slate-400">
              No A/B switching — this is your single main studio. Pull Option B from your GitHub repo, then run <b className="text-slate-200">real MATLAB</b> and <b className="text-slate-200">real CST Studio Suite</b> simulations on your machine and view actual solver result figures right here.
            </p>
          </div>
        </div>

        {/* Live status badges */}
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-[#1e2d4a] bg-[#060a14] p-3.5 flex items-center justify-between">
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-widest text-slate-500">GitHub Main Repo (Option B)</p>
              <p className="truncate text-sm font-bold text-white">
                {syncedData ? `${syncedData.fullName} @ ${syncedData.branch}` : "Not linked yet"}
              </p>
            </div>
            <GitBranch className={`h-5 w-5 ${syncedData ? "text-emerald-300" : "text-slate-500"}`} />
          </div>
          <div className="rounded-2xl border border-[#1e2d4a] bg-[#060a14] p-3.5 flex items-center justify-between">
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-widest text-slate-500">Direct MATLAB</p>
              <p className="truncate text-sm font-bold text-white">
                {matlabState === "on" ? `Connected (${matlabVer})` : bridgeHealth ? "Bridge online — MATLAB not started" : "Bridge offline"}
              </p>
            </div>
            <span className={`h-3 w-3 shrink-0 rounded-full ${showToastStatusColor(matlabState === "on", matlabState === "connecting")}`} />
          </div>
          <div className="rounded-2xl border border-[#1e2d4a] bg-[#060a14] p-3.5 flex items-center justify-between">
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-widest text-slate-500">CST Studio Suite</p>
              <p className="truncate text-sm font-bold text-white">
                {cstState === "on" ? "Connected (live)" : bridgeHealth?.cst?.installed ? "CST detected on PC" : cstState === "connecting" ? "Starting CST..." : "Bridge offline / CST off"}
              </p>
            </div>
            <span className={`h-3 w-3 shrink-0 rounded-full ${showToastStatusColor(cstState === "on", cstState === "connecting")}`} />
          </div>
        </div>
      </div>

      {/* ================= STEP 1: GITHUB OPTION B ================= */}
      <section className="glass rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-lg font-black text-white">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-400 text-xs font-black text-[#060a14]">1</span>
            Connect Option B from Your GitHub Repo (Set as Main Project)
          </h3>
          <a href="https://github.com/settings/tokens/new?scopes=repo&description=NOVAA%20Option%20B%20Sync" target="_blank" rel="noreferrer"
            className="flex items-center gap-1.5 text-xs font-bold text-cyan-300 hover:underline">
            Create GitHub PAT (for private repos) <ExternalLink className="h-3 w-3" />
          </a>
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <label className="text-xs font-bold text-slate-300">GitHub Repository URL (or owner/repo)</label>
            <input value={repoInput} onChange={e => setRepoInput(e.target.value)}
              placeholder="https://github.com/YOUR_USERNAME/YOUR_REPO"
              className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3.5 py-3 text-sm text-white placeholder:text-slate-600" />
          </div>
          <div className="lg:col-span-2">
            <label className="text-xs font-bold text-slate-300">Branch</label>
            <input value={branchInput} onChange={e => setBranchInput(e.target.value)}
              placeholder="auto (picks option-b)"
              className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-3 text-xs text-white placeholder:text-slate-500" />
          </div>
          <div className="lg:col-span-2">
            <label className="text-xs font-bold text-slate-300">Folder (optional)</label>
            <input value={folderInput} onChange={e => setFolderInput(e.target.value)}
              placeholder="auto: option-b"
              className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-3 text-xs text-white placeholder:text-slate-500" />
          </div>
          <div className="lg:col-span-3">
            <label className="text-xs font-bold text-slate-300">GitHub PAT (only for private repos)</label>
            <input type="password" value={ghTokenInput} onChange={e => setGhTokenInput(e.target.value)}
              placeholder="ghp_... (leave empty for public)"
              className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-3 text-xs text-white placeholder:text-slate-600" />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button onClick={() => syncOptionB()} disabled={syncing} className="flex items-center gap-2 rounded-xl bg-cyan-400 px-5 py-3 text-sm font-black text-[#060a14] hover:bg-cyan-300 disabled:opacity-50">
            {syncing ? <RefreshCw className="h-4 w-4 animate-spin" /> : <GitBranch className="h-4 w-4" />}
            {syncing ? "Cloning Option B from GitHub..." : "Connect & Load Option B as Main"}
          </button>
          {syncedData && (
            <button onClick={() => syncOptionB(selectedBranch || syncedData.branch)} disabled={syncing} className="flex items-center gap-2 rounded-xl border border-[#1e2d4a] bg-[#060a14] px-4 py-3 text-xs font-bold text-slate-200 hover:border-cyan-500/40">
              <RefreshCw className="h-3.5 w-3.5" /> Re-pull Latest from GitHub
            </button>
          )}
          <span className="text-xs text-slate-400">Auto-detects an <code className="text-cyan-300">option-b</code> branch or <code className="text-cyan-300">option-b</code> folder inside your repo.</span>
        </div>

        {syncError && (
          <div className="mt-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs leading-relaxed text-rose-200">
            <p className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" /><span className="whitespace-pre-wrap">{syncError}</span></p>
          </div>
        )}

        {syncedData && (
          <div className="mt-5 space-y-4 rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" /> Main Project Active: {syncedData.fullName}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-[#060a14] px-3 py-1 text-slate-300">Branch: <b className="text-cyan-300">{syncedData.branch}</b></span>
                {syncedData.folder && <span className="rounded-full bg-[#060a14] px-3 py-1 text-slate-300">Folder: <b className="text-cyan-300">{syncedData.folder}/</b></span>}
                <a href={syncedData.commitUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 rounded-full bg-[#060a14] px-3 py-1 font-mono text-[11px] text-cyan-300 hover:underline">
                  {syncedData.commitSha.slice(0, 7)} <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            {/* Branch switcher chips */}
            {syncedData.allBranches.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="mr-1 text-slate-500">Switch branch:</span>
                {syncedData.allBranches.slice(0, 12).map(b => (
                  <button key={b} onClick={() => { setBranchInput(b); syncOptionB(b); }}
                    className={`rounded-full px-3 py-1 font-bold ${syncedData.branch === b ? "bg-cyan-400 text-[#060a14]" : "bg-[#060a14] text-slate-300 hover:text-white"}`}>
                    {b}
                  </button>
                ))}
              </div>
            )}

            {/* Summary counts */}
            <div className="grid grid-cols-3 gap-2 text-center text-xs sm:grid-cols-6">
              {[
                { l: "Total Files", v: syncedData.allFiles.length },
                { l: "MATLAB .m", v: syncedData.matlabFiles.length },
                { l: "CST .cst", v: syncedData.cstFiles.length },
                { l: ".s1p / .s2p", v: syncedData.touchstoneFiles.length },
                { l: "Images", v: syncedData.imageFiles.length },
                { l: "Code Files", v: syncedData.codeFiles.length },
              ].map(s => <div key={s.l} className="rounded-xl bg-[#060a14] p-2.5"><p className="text-lg font-black text-cyan-300">{s.v}</p><p className="text-[10px] text-slate-400">{s.l}</p></div>)}
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              {/* MATLAB scripts pulled */}
              <div className="rounded-2xl bg-[#060a14] p-4">
                <h4 className="text-xs font-black uppercase tracking-wider text-cyan-300">MATLAB Scripts from Option B ({syncedData.matlabFiles.length})</h4>
                {syncedData.matlabFiles.length === 0 ? <p className="mt-2 text-xs text-slate-500">No .m files found in this branch/folder.</p> : (
                  <div className="mt-2 max-h-44 space-y-1.5 overflow-y-auto">
                    {syncedData.matlabFiles.map((f, i) => (
                      <div key={i} className="flex items-center justify-between gap-2 rounded-lg bg-[#0b1220] p-2 text-xs">
                        <span className="truncate font-mono text-slate-200" title={f.fullPathInRepo}>{f.path}</span>
                        <button onClick={() => { setMCode(f.content || ""); }} className="shrink-0 rounded bg-cyan-400 px-2 py-1 text-[10px] font-black text-[#060a14]">Load → MATLAB</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* CST files */}
              <div className="rounded-2xl bg-[#060a14] p-4">
                <h4 className="text-xs font-black uppercase tracking-wider text-lime-300">CST Projects .cst ({syncedData.cstFiles.length})</h4>
                {syncedData.cstFiles.length === 0 ? <p className="mt-2 text-xs text-slate-500">No .cst files in this folder. You can still build & simulate below.</p> : (
                  <div className="mt-2 max-h-44 space-y-1.5 overflow-y-auto">
                    {syncedData.cstFiles.map((f, i) => (
                      <div key={i} className="flex items-center justify-between gap-2 rounded-lg bg-[#0b1220] p-2 text-xs">
                        <span className="truncate font-mono text-slate-200" title={f.fullPathInRepo}>{f.path}</span>
                        <button onClick={() => { setSelectedCstRepoFile(f.rawUrl || ""); runCST(f.rawUrl); }} disabled={runningCst}
                          className="shrink-0 rounded bg-lime-400 px-2 py-1 text-[10px] font-black text-[#060a14] disabled:opacity-50">Run CST</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Touchstone .s1p */}
              <div className="rounded-2xl bg-[#060a14] p-4">
                <h4 className="text-xs font-black uppercase tracking-wider text-amber-300">S-Parameters .s1p/.s2p ({syncedData.touchstoneFiles.length})</h4>
                {syncedData.touchstoneFiles.length === 0 ? <p className="mt-2 text-xs text-slate-500">No Touchstone files in this folder.</p> : (
                  <div className="mt-2 max-h-44 space-y-1.5 overflow-y-auto">
                    {syncedData.touchstoneFiles.map((f, i) => (
                      <div key={i} className="rounded-lg bg-[#0b1220] p-2 text-xs">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate font-mono text-slate-200">{f.path}</span>
                          <button onClick={() => setActiveS1p(f)} className="shrink-0 rounded bg-amber-400 px-2 py-1 text-[10px] font-black text-[#060a14]">View S11</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Active .s1p real curve */}
            {activeS1p?.touchstone && (
              <div className="rounded-2xl bg-white p-4 text-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-black text-slate-900">Real S11 from {activeS1p.path} (parsed from Touchstone file — not simulated)</p>
                  <button onClick={() => runInMatlab(buildMatlabFromTouchstone(activeS1p.touchstone, activeS1p.path))} disabled={runningMatlab}
                    className="rounded-xl bg-[#0b3d91] px-4 py-2 text-xs font-black text-white disabled:opacity-50">
                    Plot in Real MATLAB →
                  </button>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Min S11 = {activeS1p.touchstone.minS11} dB @ {activeS1p.touchstone.minFreqGhz} GHz • VSWR = {activeS1p.touchstone.minVsWR} • −10 dB BW = {activeS1p.touchstone.bw10DbGhz} GHz
                </p>
                <div className="mt-2 h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={activeS1p.touchstone.points}>
                      <CartesianGrid stroke="#e2e8f0" />
                      <XAxis dataKey="freq" fontSize={11} stroke="#475569" />
                      <YAxis fontSize={11} stroke="#475569" domain={[-40, 0]} />
                      <Tooltip />
                      <ReferenceLine y={-10} stroke="#ef4444" strokeDasharray="4 4" />
                      <Line type="monotone" dataKey="s11" stroke="#0000cc" strokeWidth={2} dot={false} name="S1,1 (dB)" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* Code viewer + Image thumbnails */}
            {(syncedData.codeFiles.length > 0 || syncedData.imageFiles.length > 0) && (
              <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
                <div className="rounded-2xl bg-[#060a14] p-3">
                  <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Option B Source Files</p>
                  <div className="max-h-52 space-y-1 overflow-y-auto">
                    {syncedData.codeFiles.map((f, i) => (
                      <button key={i} onClick={() => setViewCodeFile(f)} className={`flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left font-mono text-[11px] ${viewCodeFile?.path === f.path ? "bg-cyan-400/15 text-cyan-300" : "text-slate-400 hover:text-white"}`}>
                        <FileCode className="h-3 w-3 shrink-0" /> <span className="truncate">{f.path}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="rounded-2xl bg-[#060a14] p-4">
                  {viewCodeFile ? (
                    <>
                      <p className="mb-2 font-mono text-xs font-bold text-cyan-300">{viewCodeFile.fullPathInRepo}</p>
                      <pre className="max-h-56 overflow-auto text-[11px] leading-relaxed text-slate-300">{viewCodeFile.content || "(Binary or empty file)"}</pre>
                    </>
                  ) : (
                    <div>
                      <p className="mb-2 text-xs font-bold text-slate-400">Result Images Stored in Your Option B Repo</p>
                      {syncedData.imageFiles.length ? (
                        <div className="grid grid-cols-3 gap-2">
                          {syncedData.imageFiles.map((im, i) => (
                            <a key={i} href={im.dataUrl || im.rawUrl} target="_blank" rel="noreferrer" className="block rounded-xl border border-[#1e2d4a] overflow-hidden">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={im.dataUrl || im.rawUrl} alt={im.path} className="h-24 w-full object-cover" />
                              <p className="truncate bg-[#0b1220] px-2 py-1 text-[9px] text-slate-400">{im.path.split("/").pop()}</p>
                            </a>
                          ))}
                        </div>
                      ) : <p className="text-xs text-slate-500">Click any file on the left to inspect its source code from Option B.</p>}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button onClick={pushBackToOptionB} disabled={pushingBack} className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs font-bold text-emerald-300">
                <UploadCloud className="h-3.5 w-3.5" /> {pushingBack ? "Pushing..." : `Push Project Results Back to ${syncedData.branch}`}
              </button>
              {pushMsg && <span className="text-xs text-cyan-300">{pushMsg}</span>}
            </div>
          </div>
        )}
      </section>

      {/* ================= STEP 2: BRIDGE SETUP BAR ================= */}
      <section className="rounded-3xl border-2 border-dashed border-cyan-500/30 bg-[#0b1220] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-base font-black text-white">
              <PlugZap className="h-5 w-5 text-cyan-300" /> Direct MATLAB & CST Bridge to Your Computer (Real Software, Real Results)
            </h3>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-400">
              <b className="text-slate-200">Works on every visitor&apos;s own PC.</b> MATLAB and CST Studio Suite are desktop programs — they never run on our cloud server. Whoever opens this website downloads the small bridge below, runs it on <i>their own computer</i>, and this page then talks <b className="text-slate-200">directly</b> to <b className="text-slate-200">that PC&apos;s real MATLAB / CST</b> at <code className="text-cyan-300">127.0.0.1</code>. Every user gets results from their own installed software, and the graphs shown are the genuine figure images MATLAB itself exported — the same graphs you get inside MATLAB.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input value={bridgeUrl} onChange={e => saveBridgeUrl(e.target.value)} className="w-52 rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-2 text-xs font-mono text-cyan-300" />
            <button onClick={() => checkBridge()} disabled={bridgeChecking} className="flex items-center gap-2 rounded-xl bg-cyan-400 px-4 py-2 text-xs font-black text-[#060a14] disabled:opacity-50">
              {bridgeChecking ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />} Check Bridge
            </button>
            <a href="bridge/aneean_bridge.py" download="aneean_bridge.py" className="flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-black text-[#060a14] hover:bg-slate-200">
              <Download className="h-3.5 w-3.5" /> Download Bridge (.py)
            </a>
            <a href="bridge/start_bridge.bat" download="start_bridge.bat" className="flex items-center gap-2 rounded-xl border border-[#1e2d4a] bg-[#0a1120] px-4 py-2 text-xs font-black text-cyan-200 hover:bg-[#0e1830]">
              <Download className="h-3.5 w-3.5" /> Windows 1-Click Launcher (.bat)
            </a>
            <a href="bridge/start_bridge.sh" download="start_bridge.sh" className="flex items-center gap-2 rounded-xl border border-[#1e2d4a] bg-[#0a1120] px-4 py-2 text-xs font-black text-cyan-200 hover:bg-[#0e1830]">
              <Download className="h-3.5 w-3.5" /> Mac/Linux Launcher (.sh)
            </a>
          </div>
        </div>

        {bridgeErr && (
          <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            <p className="font-bold">Bridge is not running yet on your PC — here is the 30-second setup:</p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-5">
              <li>Click <b>Download Bridge</b> above to save <code>aneean_bridge.py</code> on your PC (the PC with MATLAB & CST installed).</li>
              <li><b>Easiest:</b> also download the <b>Windows 1-Click Launcher (.bat)</b> (or Mac/Linux .sh) into the <b>same folder</b> and <b>double-click</b> it — it finds Python, auto-downloads the bridge if missing, verifies MATLAB/CST detection, and starts the bridge. Manual way: in Terminal/Command Prompt run <code className="rounded bg-black/40 px-2 py-0.5 text-cyan-300 select-all">python aneean_bridge.py --selftest</code> to verify first, then <code className="rounded bg-black/40 px-2 py-0.5 text-cyan-300 select-all">python aneean_bridge.py</code>. Keep that window open.</li>
              <li>This page <b>auto-detects your bridge within a few seconds</b> — MATLAB and CST turn green by themselves (or click <b>Check Bridge</b>). Real detection on your PC, no fakes.</li>
            </ol>
            {bridgeErr.startsWith("No bridge") && <p className="mt-1 text-[11px] text-amber-300/80">{bridgeErr}</p>}
          </div>
        )}

        {bridgeHealth && (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
            <span className="flex items-center gap-1.5 font-bold"><CheckCircle2 className="h-4 w-4 text-emerald-300" /> Bridge v{bridgeHealth.bridgeVersion} online on PC: {bridgeHealth.hostname}</span>
            <span>MATLAB: <b className={bridgeHealth.matlab?.installed ? "text-emerald-300" : "text-amber-300"}>{bridgeHealth.matlab?.installed ? `Found on PC${bridgeHealth.matlab?.version ? ` (${bridgeHealth.matlab.version})` : ""}` : "Not found (set PATH)"}</b></span>
            <span>CST: <b className={bridgeHealth.cst?.installed ? "text-emerald-300" : "text-amber-300"}>{bridgeHealth.cst?.installed ? "Detected on PC" : "Not detected"}</b></span>
          </div>
        )}
      </section>

      {/* ================= MATLAB + CST SIDE BY SIDE ================= */}
      <div className="grid gap-6 xl:grid-cols-2">
        {/* ---------------- DIRECT MATLAB ---------------- */}
        <section className="glass rounded-3xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-lg font-black text-white"><Code2 className="h-5 w-5 text-cyan-400" /> MATLAB — Direct Live Execution</h3>
            <button onClick={connectMATLAB} disabled={matlabState === "connecting"} className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-black text-[#060a14] ${matlabState === "on" ? "bg-emerald-400" : "bg-cyan-400"} disabled:opacity-50`}>
              {matlabState === "connecting" ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
              {matlabState === "connecting" ? "Starting MATLAB..." : matlabState === "on" ? "✓ MATLAB Connected" : "Connect MATLAB Directly"}
            </button>
          </div>

          <div className={`mt-3 rounded-2xl border p-3 text-xs ${matlabState === "on" ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200" : "border-[#1e2d4a] bg-[#060a14] text-slate-400"}`}>
            {matlabState === "on" ? (
              <p><b className="text-white">LIVE:</b> {matlabMethod} • Version <b>{matlabVer}</b></p>
            ) : (
              <p>Runs on <b>your PC&apos;s real MATLAB</b> (Antenna Toolbox MoM solver if installed, or .m scripts pulled from GitHub). Returns genuine MATLAB figure images.</p>
            )}
          </div>

          <label className="mt-4 block text-xs font-bold uppercase tracking-wider text-slate-400">MATLAB Script Editor (.m)</label>
          <textarea value={mCode} onChange={e => setMCode(e.target.value)} spellCheck={false} rows={11}
            className="mt-2 w-full rounded-2xl border border-[#1e2d4a] bg-[#060a14] p-4 font-mono text-[11px] leading-relaxed text-cyan-100" />

          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={() => runInMatlab()} disabled={runningMatlab} className="flex items-center gap-2 rounded-xl bg-cyan-400 px-4 py-2.5 text-xs font-black text-[#060a14] hover:bg-cyan-300 disabled:opacity-50">
              {runningMatlab ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              {runningMatlab ? "MATLAB Running..." : "Run Script in Real MATLAB"}
            </button>
            <button onClick={() => setMCode(buildAntennaToolboxScript(cstF0, cstEr, cstH, cstPL, cstPW))} className="rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-2.5 text-xs font-bold text-slate-200 hover:border-cyan-500/50">
              Load Current Antenna Script
            </button>
            <button onClick={() => downloadDataUrl(`data:text/plain;charset=utf-8,${encodeURIComponent(mCode)}`, "novaa_script.m")} className="rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-2.5 text-xs font-bold text-slate-300">
              Save .m
            </button>
          </div>

          {/* MATLAB Console + Real Figure Images */}
          {mOut !== null && (
            <div className="mt-4 space-y-4">
              <div className="rounded-2xl border border-[#1e2d4a] bg-[#060a14] p-4">
                <p className="mb-2 flex items-center gap-1.5 text-xs font-black text-emerald-300"><Terminal className="h-3.5 w-3.5" /> MATLAB Command Window Output</p>
                <pre className="max-h-52 overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-emerald-200">{mOut}</pre>
                {mJobDir && <p className="mt-2 text-[10px] text-slate-500">Saved on your PC: {mJobDir}</p>}
              </div>
              {mImages.length > 0 && (
                <div>
                  <p className="mb-2 text-xs font-black uppercase tracking-wider text-cyan-300">Real MATLAB Result Images ({mImages.length})</p>
                  <div className="space-y-4">
                    {mImages.map((img, i) => (
                      <div key={i} className="overflow-hidden rounded-xl border border-slate-600 shadow-lg">
                        <div className="flex items-center justify-between bg-[#f5a800] px-3 py-1.5 text-xs font-bold text-[#1a1a1a]">
                          <span>▫ MATLAB Figure {i + 1} (real MATLAB export)</span>
                          <button onClick={() => downloadDataUrl(img, `matlab_figure_${i + 1}.png`)} className="rounded bg-white px-2 py-0.5 text-[10px] font-black text-slate-800">Save PNG</button>
                        </div>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={img} alt={`MATLAB figure ${i + 1}`} className="w-full bg-white" />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* ---------------- DIRECT CST STUDIO SUITE ---------------- */}
        <section className="glass rounded-3xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-lg font-black text-white"><Antenna className="h-5 w-5 text-lime-300" /> CST Studio Suite — Direct Solver Link</h3>
            <button onClick={connectCST} disabled={cstState === "connecting"} className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-black text-[#060a14] ${cstState === "on" ? "bg-emerald-400" : "bg-lime-400"} disabled:opacity-50`}>
              {cstState === "connecting" ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
              {cstState === "connecting" ? "Connecting to CST..." : cstState === "on" ? "✓ CST Connected" : "Connect CST Studio Directly"}
            </button>
          </div>

          <div className={`mt-3 rounded-2xl border p-3 text-xs ${cstState === "on" ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200" : "border-[#1e2d4a] bg-[#060a14] text-slate-400"}`}>
            {cstState === "on" ? (
              <p><b className="text-white">LIVE:</b> {cstMethod} • {cstVersion}</p>
            ) : (
              <p>Builds your antenna model directly inside <b>CST Microwave Studio</b> on your PC, runs the <b>Time Domain Solver</b>, and returns real S-parameters & farfield data.</p>
            )}
          </div>

          {/* Parameters */}
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="text-[11px] font-bold text-slate-400">Freq (GHz)</label>
              <input type="number" step="0.05" value={cstF0} onChange={e => setCstF0(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-[#1e2d4a] bg-[#060a14] px-2.5 py-2 text-xs text-white" />
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-400">εr (F4BME=2.2)</label>
              <input type="number" step="0.1" value={cstEr} onChange={e => setCstEr(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-[#1e2d4a] bg-[#060a14] px-2.5 py-2 text-xs text-white" />
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-400">tanδ</label>
              <input type="number" step="0.0001" value={cstTanD} onChange={e => setCstTanD(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-[#1e2d4a] bg-[#060a14] px-2.5 py-2 text-xs text-white" />
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-400">Substrate h (mm)</label>
              <input type="number" step="0.05" value={cstH} onChange={e => setCstH(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-[#1e2d4a] bg-[#060a14] px-2.5 py-2 text-xs text-white" />
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-400">Patch L (mm)</label>
              <input type="number" step="0.5" value={cstPL} onChange={e => setCstPL(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-[#1e2d4a] bg-[#060a14] px-2.5 py-2 text-xs text-white" />
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-400">Patch W (mm)</label>
              <input type="number" step="0.5" value={cstPW} onChange={e => setCstPW(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-[#1e2d4a] bg-[#060a14] px-2.5 py-2 text-xs text-white" />
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-400">Ground (mm)</label>
              <input type="number" step="1" value={cstGW} onChange={e => setCstGW(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-[#1e2d4a] bg-[#060a14] px-2.5 py-2 text-xs text-white" />
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-400">Shape</label>
              <select value={cstShape} onChange={e => setCstShape(e.target.value)} className="mt-1 w-full rounded-lg border border-[#1e2d4a] bg-[#060a14] px-2 py-2 text-xs text-white">
                <option value="cross">Cross-shaped</option>
                <option value="patch">Rectangular patch</option>
              </select>
            </div>
          </div>
          <label className="mt-2 flex items-center gap-2 text-xs text-slate-300">
            <input type="checkbox" checked={cstDual} onChange={e => setCstDual(e.target.checked)} className="accent-lime-400" /> Dual-polarized (two 50 Ω probe feeds — S11 & S22) — substrate preset matches your reference (F4BME220 εr=2.2, tanδ=0.0007, h=1.5 mm)
          </label>

          <div className="mt-4 flex flex-wrap gap-2">
            <button onClick={() => runCST()} disabled={runningCst} className="flex items-center gap-2 rounded-xl bg-lime-400 px-4 py-2.5 text-xs font-black text-[#060a14] hover:bg-lime-300 disabled:opacity-50">
              {runningCst ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
              {runningCst ? "CST Solver Running..." : "Build & Simulate in Real CST Studio"}
            </button>
            {syncedData && syncedData.cstFiles.length > 0 && (
              <button onClick={() => runCST(selectedCstRepoFile || syncedData.cstFiles[0].rawUrl)} disabled={runningCst}
                className="rounded-xl border border-lime-500/40 bg-lime-500/10 px-3 py-2.5 text-xs font-bold text-lime-300">
                Run .cst from GitHub Option B →
              </button>
            )}
          </div>

          {/* CST results */}
          {cstRes && (
            <div className="mt-4 space-y-4">
              {cstRes.running && (
                <div className="rounded-2xl border border-lime-500/30 bg-lime-500/10 p-4 text-xs text-lime-200">
                  <p className="font-bold">CST Studio Suite is running on your PC...</p>
                  <p className="mt-1">Building geometry → meshing → running Time Domain Solver → reading S1,1 & Farfields. CST window will open on your screen. First run can take 2–15 minutes depending on mesh.</p>
                </div>
              )}
              {cstRes.error && (
                <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200 whitespace-pre-wrap">
                  {cstRes.error}
                  {cstRes.log && <pre className="mt-2 text-[11px] text-rose-300">{cstRes.log.join("\n")}</pre>}
                </div>
              )}
              {cstRes.ok && (
                <>
                  <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                    <p className="flex items-center gap-2 text-sm font-black text-emerald-300"><CheckCircle2 className="h-4 w-4" /> Real CST Solver Results</p>
                    <p className="mt-1 text-xs text-emerald-100">{cstRes.summary || `${cstRes.s11?.length || 0} S11 points, ${cstRes.farfield?.length || 0} farfield points (${cstRes.durationSec}s)`}</p>
                    {cstRes.metrics && cstRes.metrics.minS11 !== undefined && (
                      <div className="mt-2 flex flex-wrap gap-3 text-xs text-white">
                        <span className="rounded-lg bg-[#060a14] px-2.5 py-1">S11 min: <b className="text-amber-300">{cstRes.metrics.minS11} dB</b></span>
                        <span className="rounded-lg bg-[#060a14] px-2.5 py-1">at <b>{cstRes.metrics.minFreqGhz} GHz</b></span>
                        <span className="rounded-lg bg-[#060a14] px-2.5 py-1">Solver time: <b>{cstRes.durationSec}s</b></span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: "s11", label: `S11 Curve (${cstRes.s11?.length || 0} pts)` },
                      { id: "farfield", label: `Farfield (${cstRes.farfield?.length || 0} pts)` },
                      { id: "log", label: "Solver Log" },
                    ].map(t => (
                      <button key={t.id} onClick={() => setCstTab(t.id as any)}
                        className={`rounded-full px-3 py-1.5 text-xs font-bold ${cstTab === t.id ? "bg-lime-400 text-[#060a14]" : "bg-[#060a14] text-slate-400 border border-[#1e2d4a]"}`}>{t.label}</button>
                    ))}
                  </div>

                  {cstTab === "s11" && cstRes.s11 && cstRes.s11.length >= 2 && (
                    <MatlabWindow title="S-Parameters — Real CST Studio Solver" downloadName="cst_real_sparameters.png">
                      <SParamFigure d={toSParamData(cstRes.s11, cstRes.s22)} label="Data read directly from CST Studio Suite Time Domain Solver via NOVAA Bridge" />
                    </MatlabWindow>
                  )}

                  {cstTab === "farfield" && (
                    cstRes.farfield && cstRes.farfield.length >= 2 ? (
                      <MatlabWindow title="Farfield — Real CST Studio Solver" downloadName="cst_real_farfield.png">
                        <FarfieldFigure d={toFarfieldData(cstRes.farfield, cstF0)} label="Extracted directly from CST Farfield monitor (3D pattern)" />
                      </MatlabWindow>
                    ) : <p className="text-xs text-slate-400">CST did not return farfield samples (check farfield monitor frequency in your .cst). S11 curve is available in S11 tab.</p>
                  )}

                  {cstTab === "log" && (
                    <pre className="max-h-48 overflow-auto rounded-2xl bg-[#060a14] p-4 text-xs text-slate-300 whitespace-pre-wrap">{Array.isArray(cstRes.log) ? cstRes.log.join("\n") : String(cstRes.log || "")}</pre>
                  )}

                  <button onClick={plotCSTinMATLAB} disabled={runningMatlab} className="w-full rounded-xl bg-cyan-400 py-3 text-xs font-black text-[#060a14] hover:bg-cyan-300 disabled:opacity-50">
                    Plot CST Results in Real MATLAB & Verify (S11 + Polar) →
                  </button>
                  {cstRes.cstFile && <p className="text-[11px] text-slate-500">Project saved on PC at: {cstRes.cstFile}</p>}
                </>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
