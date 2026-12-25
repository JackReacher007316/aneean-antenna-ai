"use client";

import { useState } from "react";
import {
  LineChart, Line, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine, Legend,
} from "recharts";
import {
  Brain, ScanEye, Layers, Activity, Waves, Gauge, ArrowRight, CheckCircle2,
  AlertTriangle, Lightbulb, CircuitBoard, Ruler, Crosshair, FileImage,
} from "lucide-react";
import { PolarPattern, SmithChart, PatternHeatmap } from "./charts";
import { MatlabWindow, FarfieldFigure, SParamFigure, SpecTable } from "./CSTFigures";

const GRAPH_TABS = [
  { id: "rl", label: "Return Loss & VSWR" },
  { id: "imp", label: "Impedance & Phase" },
  { id: "eff", label: "Efficiency & Axial Ratio" },
  { id: "pat", label: "Radiation Patterns" },
  { id: "3d", label: "3D Pattern Map" },
  { id: "smith", label: "Smith Chart" },
];

const PRIO_STYLE: Record<string, string> = {
  High: "border-rose-500/40 bg-rose-500/10 text-rose-300",
  Medium: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  Low: "border-slate-500/40 bg-slate-500/10 text-slate-300",
};

function ParamCard({ label, value, unit, hint, good }: { label: string; value: string; unit?: string; hint: string; good?: boolean }) {
  return (
    <div className="rounded-2xl border border-[#1e2d4a] bg-[#0b1220] p-3.5">
      <p className="text-[10px] uppercase tracking-widest text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-black text-white">
        {value} {unit && <span className="text-xs font-semibold text-slate-400">{unit}</span>}
      </p>
      <p className={`mt-0.5 text-[11px] ${good === undefined ? "text-slate-500" : good ? "text-emerald-400" : "text-amber-400"}`}>{hint}</p>
    </div>
  );
}

export default function AnalyzerReport({ analysis, preview, fileName, onUseInDesigner, onVerify }: {
  analysis: any; preview?: string; fileName?: string; onUseInDesigner: () => void; onVerify?: () => void;
}) {
  const a = analysis;
  const [gtab, setGtab] = useState("rl");
  const [ftab, setFtab] = useState("ff90");
  const isPhoto = a.isImage && preview;
  const cst = a.cst;

  return (
    <div className="space-y-5">
      {/* ============ AI VISION HEADER ============ */}
      <div className="glass rounded-3xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-lg font-black text-white">
            <ScanEye className="h-5 w-5 text-cyan-400" /> AI Vision Analysis
            <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-300">COMPLETE</span>
          </h3>
          <div className="flex gap-2">
            {onVerify && (
              <button onClick={onVerify} className="flex items-center gap-2 rounded-xl bg-emerald-400 px-4 py-2 text-xs font-black text-[#060a14] hover:bg-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" /> Verify in MATLAB
              </button>
            )}
            <button onClick={onUseInDesigner} className="flex items-center gap-2 rounded-xl bg-cyan-400 px-4 py-2 text-xs font-black text-[#060a14] hover:bg-cyan-300">
              Send Parameters to Designer <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="mt-4 grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
          {/* Image preview with detection overlay */}
          <div>
            {isPhoto ? (
              <div className="relative overflow-hidden rounded-2xl border border-[#1e2d4a] bg-[#060a14]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={preview} alt={fileName} className="h-64 w-full object-cover opacity-90" />
                {/* scanline */}
                <div className="pointer-events-none absolute inset-x-0 h-16 bg-cyan-400/10 scanline" style={{ top: 0 }} />
                {/* ground plane */}
                <div className="absolute rounded-md border-2 border-dashed border-cyan-400/70" style={{ left: `${a.features.ground.x * 100}%`, top: `${a.features.ground.y * 100}%`, width: `${a.features.ground.w * 100}%`, height: `${a.features.ground.h * 100}%` }}>
                  <span className="absolute -top-5 left-0 rounded bg-cyan-400 px-1.5 py-0.5 text-[9px] font-black text-[#060a14]">GROUND PLANE {a.geometry.groundL}×{a.geometry.groundW}mm</span>
                </div>
                {/* patch */}
                <div className="absolute rounded-sm border-2 border-lime-400" style={{ left: `${a.features.patch.x * 100}%`, top: `${a.features.patch.y * 100}%`, width: `${a.features.patch.w * 100}%`, height: `${a.features.patch.h * 100}%` }}>
                  <span className="absolute -bottom-5 left-0 rounded bg-lime-400 px-1.5 py-0.5 text-[9px] font-black text-[#060a14]">RADIATING ELEMENT</span>
                </div>
                {/* feed point */}
                <div className="absolute" style={{ left: `${a.features.feed.x * 100}%`, top: `${a.features.feed.y * 100}%` }}>
                  <span className="absolute -left-2 -top-2 h-4 w-4 rounded-full border-2 border-amber-400 bg-amber-400/40 pulse-dot" />
                  <span className="absolute left-3 top-0 whitespace-nowrap rounded bg-amber-400 px-1.5 py-0.5 text-[9px] font-black text-[#060a14]">FEED POINT</span>
                </div>
                <div className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-full bg-[#060a14]/85 px-2.5 py-1 text-[10px] font-bold text-cyan-300">
                  <Crosshair className="h-3 w-3" /> AI VISION • {a.extracted.confidence}% CONFIDENCE
                </div>
              </div>
            ) : (
              <div className="flex h-64 flex-col items-center justify-center rounded-2xl border border-[#1e2d4a] bg-[#060a14]">
                <FileImage className="h-10 w-10 text-slate-600" />
                <p className="mt-2 max-w-[240px] text-center text-xs text-slate-500">{fileName} — parsed as {a.extracted.detectedType}. Upload a JPG/PNG photo to see visual feature detection.</p>
              </div>
            )}
            {/* Type candidates */}
            <div className="mt-3 rounded-2xl border border-[#1e2d4a] bg-[#060a14] p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Detected Antenna Type</p>
              <div className="mt-2 space-y-2">
                {a.typeCandidates.map((t: any, i: number) => (
                  <div key={i}>
                    <div className="flex justify-between text-xs">
                      <span className={i === 0 ? "font-bold text-white" : "text-slate-400"}>{t.type}</span>
                      <span className={i === 0 ? "font-bold text-cyan-300" : "text-slate-500"}>{t.conf}%</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-800">
                      <div className={`h-full rounded-full ${i === 0 ? "bg-cyan-400" : "bg-slate-600"}`} style={{ width: `${t.conf}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Extraction summary + geometry */}
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              {[
                { l: "File Class", v: a.extracted.detectedType },
                { l: "Antenna Type", v: a.antennaType, hi: true },
                { l: "Substrate (est.)", v: a.extracted.materialGuess },
                { l: "Feed Structure (est.)", v: a.extracted.feedGuess },
              ].map(x => (
                <div key={x.l} className="rounded-xl bg-[#060a14] p-3">
                  <p className="text-[10px] uppercase tracking-widest text-slate-500">{x.l}</p>
                  <p className={`mt-1 text-sm font-bold ${x.hi ? "text-cyan-300" : "text-white"}`}>{x.v}</p>
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-[#1e2d4a] bg-[#060a14] p-4">
              <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500"><Ruler className="h-3.5 w-3.5 text-cyan-400" /> Extracted Geometry (mm)</p>
              <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
                {[
                  ["Patch L", a.geometry.patchL], ["Patch W", a.geometry.patchW],
                  ["Ground L", a.geometry.groundL], ["Ground W", a.geometry.groundW],
                  ["Inset Depth", a.geometry.insetDepth], ["Feed Width", a.geometry.feedWidth],
                  ["Substrate h", a.geometry.substrateH], ["εr (guess)", a.geometry.erGuess],
                ].map(([l, v]) => (
                  <div key={l as string} className="flex justify-between border-b border-[#1e2d4a] pb-1.5">
                    <span className="text-slate-400">{l}</span><span className="font-bold text-white">{v}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-cyan-500/30 bg-cyan-500/5 p-4">
              <p className="flex items-center gap-2 text-sm font-bold text-cyan-300"><Brain className="h-4 w-4" /> AI Verdict</p>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-300">{a.verdict}</p>
            </div>

            <div className="space-y-1.5">
              {a.extracted.warnings.map((w: string, i: number) => (
                <p key={i} className="flex items-start gap-1.5 text-xs text-amber-300"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{w}</p>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ============ FULL PARAMETER GRID ============ */}
      <div>
        <h4 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-400"><CircuitBoard className="h-4 w-4 text-cyan-400" /> Full RF Parameter Set</h4>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <ParamCard label="Resonant Freq" value={a.detectedFreq.toFixed(2)} unit="GHz" hint="Extracted from file" />
          <ParamCard label="Gain" value={a.gain.toFixed(2)} unit="dBi" hint={a.gain > 7 ? "Strong" : "Moderate"} good={a.gain > 7} />
          <ParamCard label="S11 (min)" value={a.s11.toFixed(1)} unit="dB" hint={a.s11 < -15 ? "Within spec" : "Needs match"} good={a.s11 < -15} />
          <ParamCard label="VSWR" value={a.vswr.toFixed(2)} hint={a.vswr < 1.5 ? "Excellent" : a.vswr < 2 ? "Acceptable" : "Poor"} good={a.vswr < 2} />
          <ParamCard label="Efficiency" value={(a.efficiency * 100).toFixed(1)} unit="%" hint={a.efficiency > 0.85 ? "High" : "Lossy"} good={a.efficiency > 0.85} />
          <ParamCard label="Bandwidth" value={a.bandwidthGhz.toFixed(3)} unit="GHz" hint={`${a.params2.bwPercent}% fractional`} />
          <ParamCard label="Directivity" value={a.params2.directivity.toFixed(2)} unit="dBi" hint="Computed from gain/η" />
          <ParamCard label="Beamwidth" value={`${a.params2.beamwidth}°`} hint="Half-power (E-plane)" />
          <ParamCard label="Front/Back" value={a.params2.fbr.toFixed(1)} unit="dB" hint={a.params2.fbr > 15 ? "Good isolation" : "Back lobe high"} good={a.params2.fbr > 15} />
          <ParamCard label="Cross-Pol" value={a.params2.crossPol.toFixed(1)} unit="dB" hint={a.params2.crossPol < -18 ? "Clean" : "Needs symmetry"} good={a.params2.crossPol < -18} />
          <ParamCard label="Q Factor" value={a.params2.qFactor.toFixed(1)} hint="Loaded Q estimate" />
          <ParamCard label="Zin @ f0" value={`${a.params2.zinR.toFixed(0)}${a.params2.zinX >= 0 ? "+" : ""}${a.params2.zinX.toFixed(0)}j`} unit="Ω" hint={`∠ ${a.params2.zinPhase.toFixed(0)}°`} good={Math.abs(a.params2.zinR - 50) < 12} />
        </div>
      </div>

      {/* ============ GRAPH TABS ============ */}
      <div className="glass rounded-3xl p-5">
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[#1e2d4a] pb-3">
          {GRAPH_TABS.map(t => (
            <button key={t.id} onClick={() => setGtab(t.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${gtab === t.id ? "bg-cyan-400 text-[#060a14]" : "bg-[#060a14] text-slate-400 border border-[#1e2d4a] hover:text-white"}`}>
              {t.label}
            </button>
          ))}
        </div>

        <div className="mt-4">
          {gtab === "rl" && (
            <div className="grid gap-5 lg:grid-cols-2">
              <div>
                <h4 className="flex items-center gap-2 text-sm font-bold text-white"><Activity className="h-4 w-4 text-cyan-400" /> S11 — Return Loss</h4>
                <div className="mt-2 h-[260px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={a.s11Curve}>
                      <CartesianGrid stroke="#1e2d4a" strokeDasharray="3 3" />
                      <XAxis dataKey="freq" stroke="#64748b" fontSize={11} />
                      <YAxis stroke="#64748b" fontSize={11} />
                      <Tooltip contentStyle={{ background: "#0b1220", border: "1px solid #1e2d4a", borderRadius: 12 }} />
                      <ReferenceLine y={-10} stroke="#ef4444" strokeDasharray="4 4" label={{ value: "-10 dB", fill: "#ef4444", fontSize: 10 }} />
                      <Area type="monotone" dataKey="s11" stroke="#22d3ee" fill="rgba(34,211,238,0.15)" strokeWidth={2} name="S11 (dB)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div>
                <h4 className="text-sm font-bold text-white">VSWR & Realized Gain</h4>
                <div className="mt-2 h-[260px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={a.s11Curve}>
                      <CartesianGrid stroke="#1e2d4a" strokeDasharray="3 3" />
                      <XAxis dataKey="freq" stroke="#64748b" fontSize={11} />
                      <YAxis stroke="#64748b" fontSize={11} />
                      <Tooltip contentStyle={{ background: "#0b1220", border: "1px solid #1e2d4a", borderRadius: 12 }} />
                      <Legend />
                      <ReferenceLine y={2} stroke="#f59e0b" strokeDasharray="4 4" />
                      <Line type="monotone" dataKey="vswr" stroke="#a3e635" strokeWidth={2} dot={false} name="VSWR" />
                      <Line type="monotone" dataKey="gain" stroke="#f59e0b" strokeWidth={2} dot={false} name="Gain (dBi)" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {gtab === "imp" && (
            <div className="grid gap-5 lg:grid-cols-2">
              <div>
                <h4 className="text-sm font-bold text-white">Input Impedance — R & X</h4>
                <div className="mt-2 h-[260px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={a.impedanceCurve}>
                      <CartesianGrid stroke="#1e2d4a" strokeDasharray="3 3" />
                      <XAxis dataKey="freq" stroke="#64748b" fontSize={11} />
                      <YAxis stroke="#64748b" fontSize={11} />
                      <Tooltip contentStyle={{ background: "#0b1220", border: "1px solid #1e2d4a", borderRadius: 12 }} />
                      <Legend />
                      <ReferenceLine y={50} stroke="#22d3ee" strokeDasharray="4 4" label={{ value: "50Ω", fill: "#22d3ee", fontSize: 10 }} />
                      <ReferenceLine y={0} stroke="#334155" />
                      <Line type="monotone" dataKey="r" stroke="#22d3ee" strokeWidth={2} dot={false} name="Resistance (Ω)" />
                      <Line type="monotone" dataKey="x" stroke="#f59e0b" strokeWidth={2} dot={false} name="Reactance (Ω)" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div>
                <h4 className="text-sm font-bold text-white">|Z| Magnitude & Phase</h4>
                <div className="mt-2 h-[260px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={a.impedanceCurve}>
                      <CartesianGrid stroke="#1e2d4a" strokeDasharray="3 3" />
                      <XAxis dataKey="freq" stroke="#64748b" fontSize={11} />
                      <YAxis stroke="#64748b" fontSize={11} />
                      <Tooltip contentStyle={{ background: "#0b1220", border: "1px solid #1e2d4a", borderRadius: 12 }} />
                      <Legend />
                      <Line type="monotone" dataKey="mag" stroke="#a3e635" strokeWidth={2} dot={false} name="|Z| (Ω)" />
                      <Line type="monotone" dataKey="phase" stroke="#c084fc" strokeWidth={2} dot={false} name="Phase (°)" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {gtab === "eff" && (
            <div className="grid gap-5 lg:grid-cols-2">
              <div>
                <h4 className="text-sm font-bold text-white">Radiation & Total Efficiency</h4>
                <div className="mt-2 h-[260px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={a.efficiencyCurve}>
                      <CartesianGrid stroke="#1e2d4a" strokeDasharray="3 3" />
                      <XAxis dataKey="freq" stroke="#64748b" fontSize={11} />
                      <YAxis stroke="#64748b" fontSize={11} domain={[0, 100]} />
                      <Tooltip contentStyle={{ background: "#0b1220", border: "1px solid #1e2d4a", borderRadius: 12 }} />
                      <Legend />
                      <Area type="monotone" dataKey="rad" stroke="#22d3ee" fill="rgba(34,211,238,0.12)" strokeWidth={2} name="Radiation η (%)" />
                      <Area type="monotone" dataKey="total" stroke="#a3e635" fill="rgba(163,230,53,0.12)" strokeWidth={2} name="Total η (%)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div>
                <h4 className="text-sm font-bold text-white">Axial Ratio (Polarization Purity)</h4>
                <div className="mt-2 h-[260px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={a.axialCurve}>
                      <CartesianGrid stroke="#1e2d4a" strokeDasharray="3 3" />
                      <XAxis dataKey="freq" stroke="#64748b" fontSize={11} />
                      <YAxis stroke="#64748b" fontSize={11} />
                      <Tooltip contentStyle={{ background: "#0b1220", border: "1px solid #1e2d4a", borderRadius: 12 }} />
                      <ReferenceLine y={3} stroke="#ef4444" strokeDasharray="4 4" label={{ value: "3 dB CP limit", fill: "#ef4444", fontSize: 10 }} />
                      <Line type="monotone" dataKey="ar" stroke="#f59e0b" strokeWidth={2} dot={false} name="Axial Ratio (dB)" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {gtab === "pat" && (
            <div className="grid gap-5 lg:grid-cols-2">
              <div className="rounded-2xl bg-[#060a14] p-4">
                <PolarPattern points={a.pattern.points} gain={a.gain} title="E-Plane (Azimuth)" />
              </div>
              <div className="rounded-2xl bg-[#060a14] p-4">
                <PolarPattern points={a.elevationPattern.points} gain={a.gain} title="H-Plane (Elevation)" />
              </div>
              <div className="grid grid-cols-3 gap-3 text-center text-xs lg:col-span-2">
                <div className="rounded-xl bg-[#060a14] p-3"><p className="text-slate-500">HPBW (E)</p><p className="mt-0.5 text-base font-bold text-white">{a.pattern.beamwidth}°</p></div>
                <div className="rounded-xl bg-[#060a14] p-3"><p className="text-slate-500">HPBW (H)</p><p className="mt-0.5 text-base font-bold text-white">{a.elevationPattern.beamwidth}°</p></div>
                <div className="rounded-xl bg-[#060a14] p-3"><p className="text-slate-500">Directivity</p><p className="mt-0.5 text-base font-bold text-white">{a.params2.directivity.toFixed(1)} dBi</p></div>
              </div>
            </div>
          )}

          {gtab === "3d" && (
            <div>
              <h4 className="flex items-center gap-2 text-sm font-bold text-white"><Waves className="h-4 w-4 text-lime-300" /> Full-Sphere Radiation Intensity (θ × φ)</h4>
              <div className="mt-3"><PatternHeatmap heatmap={a.heatmap} gain={a.gain} /></div>
            </div>
          )}

          {gtab === "smith" && (
            <div className="flex flex-wrap items-center gap-8">
              <SmithChart real={a.params2.zinR / 100} imag={a.params2.zinX / 100} zinR={a.params2.zinR} zinX={a.params2.zinX} />
              <div className="space-y-2 text-sm">
                <p className="text-slate-400">Input impedance @ {a.detectedFreq.toFixed(2)} GHz</p>
                <p className="text-2xl font-black text-white">{a.params2.zinR.toFixed(1)} {a.params2.zinX >= 0 ? "+" : "−"} j{Math.abs(a.params2.zinX).toFixed(1)} Ω</p>
                <p className="text-slate-400">Normalized: {(a.params2.zinR / 50).toFixed(2)} {a.params2.zinX >= 0 ? "+" : "−"} j{(Math.abs(a.params2.zinX) / 50).toFixed(2)}</p>
                <p className="text-slate-400">Reflection |Γ|: {Math.pow(10, a.s11 / 20).toFixed(3)} ∠ {a.params2.zinPhase.toFixed(0)}°</p>
                <p className={`font-bold ${a.vswr < 1.5 ? "text-emerald-300" : a.vswr < 2 ? "text-lime-300" : "text-amber-300"}`}>
                  Match Quality: {a.vswr < 1.5 ? "Excellent (VSWR " + a.vswr.toFixed(2) + ")" : a.vswr < 2 ? "Good (VSWR " + a.vswr.toFixed(2) + ")" : "Needs matching (VSWR " + a.vswr.toFixed(2) + ")"}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ============ DIMENSIONS & SUBSTRATE (CST REPORT STYLE) ============ */}
      {cst && (
        <div className="grid gap-5 lg:grid-cols-2">
          <SpecTable rows={cst.specs} title="1. Antenna dimensions & substrate details" accent="Extracted from your uploaded file — values cross-checked with the transmission-line model." />
          <SpecTable rows={cst.radiation} title="2. Radiation plot frequency & quantity" accent="Read from the farfield figure below — directivity is shown, gain derived from port efficiencies." />
        </div>
      )}

      {/* ============ CST / MATLAB STYLE FIGURES ============ */}
      {cst && (
        <div>
          <h4 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-400">
            <Waves className="h-4 w-4 text-amber-300" /> CST Studio / MATLAB Style Figures — exportable as PNG
          </h4>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {[
              { id: "ff90", label: "Farfield Directivity (Phi=90)" },
              { id: "ff0", label: "Farfield Directivity (Phi=0)" },
              { id: "sp", label: "S-Parameters [Magnitude in dB]" },
            ].map(t => (
              <button key={t.id} onClick={() => setFtab(t.id)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${ftab === t.id ? "bg-amber-400 text-[#060a14]" : "border border-[#1e2d4a] bg-[#060a14] text-slate-400 hover:text-white"}`}>
                {t.label}
              </button>
            ))}
          </div>
          <div className="mt-4 grid gap-5 lg:grid-cols-2">
            {ftab === "ff90" && (
              <MatlabWindow title="Figure 1" downloadName={`farfield_phi90_${cst.freqGhz}GHz.png`}>
                <FarfieldFigure d={cst.farfieldPhi90} label={`Excitation: ${cst.farfieldPhi90.port} • ${cst.shape.split(",")[0]}`} />
              </MatlabWindow>
            )}
            {ftab === "ff0" && (
              <MatlabWindow title="Figure 2" downloadName={`farfield_phi0_${cst.freqGhz}GHz.png`}>
                <FarfieldFigure d={cst.farfieldPhi0} label={`Excitation: Port 1 • φ = 0° cut`} />
              </MatlabWindow>
            )}
            {ftab === "sp" && (
              <div className="lg:col-span-2">
                <MatlabWindow title="S-Parameters" downloadName={`sparameters_${cst.freqGhz}GHz.png`}>
                  <SParamFigure d={cst.sparams} label={`S1,1 dips to ${cst.sparams.minS11} dB at ${cst.sparams.resonance1} GHz • ${cst.ports}-port model`} />
                </MatlabWindow>
              </div>
            )}
            <div className="rounded-2xl border border-[#1e2d4a] bg-[#0b1220] p-4 text-sm">
              <p className="font-bold text-amber-300">How to read this figure</p>
              <ul className="mt-2 space-y-1.5 text-xs text-slate-400">
                <li>▸ Red trace = farfield {cst.farfieldPhi90.quantity} in dB, radial scale 0 → −20 dB</li>
                <li>▸ Olive ring = −3 dB reference level</li>
                <li>▸ Dark blue line = main-lobe direction ({cst.farfieldPhi90.mainLobeDir.toFixed(0)}°)</li>
                <li>▸ Light blue lines = 3-dB angular width edges ({cst.farfieldPhi90.beamwidth.toFixed(1)}°)</li>
                <li>▸ Export the PNG and paste it straight into your CST/MATLAB report</li>
              </ul>
              <button onClick={() => setFtab(ftab === "ff90" ? "sp" : "ff90")} className="mt-3 w-full rounded-lg bg-amber-400 py-2 text-xs font-black text-[#060a14]">
                Switch to {ftab === "ff90" ? "S-Parameters" : "Farfield Phi=90"} →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============ SUGGESTIONS ============ */}
      <div>
        <h4 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-400"><Lightbulb className="h-4 w-4 text-lime-300" /> AI Improvement Suggestions ({a.suggestions.length})</h4>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {a.suggestions.map((s: any, i: number) => (
            <div key={i} className="rounded-2xl border border-[#1e2d4a] bg-[#0b1220] p-4 card-hover">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-bold text-white">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#060a14] text-[11px] font-black text-cyan-300">{i + 1}</span>
                  {s.title}
                </span>
                <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-black ${PRIO_STYLE[s.priority]}`}>{s.priority.toUpperCase()}</span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">{s.desc}</p>
              <div className="mt-2.5 flex items-center justify-between">
                <span className="rounded-full bg-[#060a14] px-2.5 py-1 text-[10px] font-bold text-slate-400">{s.category}</span>
                <span className="flex items-center gap-1 text-[11px] font-bold text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" /> {s.impact}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ============ GEOMETRY VISUAL ============ */}
      <div className="glass rounded-3xl p-5">
        <h4 className="flex items-center gap-2 text-sm font-bold text-white"><Layers className="h-4 w-4 text-cyan-400" /> Reconstructed Geometry (Top View)</h4>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-8 rounded-2xl bg-[#060a14] p-6">
          <div className="relative">
            {/* ground */}
            <div className="relative rounded-lg border-2 border-dashed border-cyan-500/60 bg-cyan-500/5" style={{ width: 240, height: 200 }}>
              <span className="absolute -top-6 left-0 text-[10px] font-bold text-cyan-300">GROUND {a.geometry.groundL}×{a.geometry.groundW} mm</span>
              {/* patch */}
              <div className="absolute left-1/2 top-[22%] flex -translate-x-1/2 items-center justify-center rounded-sm border-2 border-lime-400 bg-lime-400/15" style={{ width: 110, height: 90 }}>
                <span className="text-[9px] font-black text-lime-300">PATCH {a.geometry.patchL}×{a.geometry.patchW}</span>
              </div>
              {/* feed line */}
              <div className="absolute left-1/2 top-[67%] h-[33%] w-2 -translate-x-1/2 bg-amber-400/80" />
              <span className="absolute bottom-1 left-1/2 -translate-x-1/2 text-[9px] font-bold text-amber-300">FEED {a.geometry.feedWidth}mm</span>
            </div>
          </div>
          <div className="space-y-2 text-sm">
            <p className="flex items-center gap-2 text-slate-300"><span className="h-3 w-3 rounded-sm bg-lime-400" /> Radiating element — {a.antennaType}</p>
            <p className="flex items-center gap-2 text-slate-300"><span className="h-3 w-3 rounded-sm border border-dashed border-cyan-400" /> Ground plane (est. 1.5× patch)</p>
            <p className="flex items-center gap-2 text-slate-300"><span className="h-3 w-3 rounded-sm bg-amber-400" /> {a.extracted.feedGuess}</p>
            <p className="mt-3 text-xs text-slate-500">Substrate: {a.extracted.materialGuess} • h = {a.geometry.substrateH} mm</p>
            <p className="text-xs text-slate-500">Inset depth: {a.geometry.insetDepth} mm • εr ≈ {a.geometry.erGuess}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
