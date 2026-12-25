"use client";

import { useEffect, useRef } from "react";

// ---------- Polar Pattern SVG ----------
export function PolarPattern({ points, gain, title }: { points: { angle: number; magnitude: number; db: number }[]; gain: number; title?: string }) {
  const cx = 130, cy = 130, R = 100;
  const maxMag = Math.max(...points.map(p => p.magnitude), 0.1);
  const path = points.map((p, i) => {
    const rad = ((p.angle - 90) * Math.PI) / 180;
    const r = (p.magnitude / maxMag) * R;
    const x = cx + r * Math.cos(rad);
    const y = cy + r * Math.sin(rad);
    return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  const circles = [0.25, 0.5, 0.75, 1];
  const spokes = [0, 45, 90, 135, 180, 225, 270, 315];
  return (
    <div className="flex flex-col items-center">
      {title && <p className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-400">{title}</p>}
      <svg viewBox="0 0 260 260" className="w-full max-w-[260px]">
        {circles.map(c => <circle key={c} cx={cx} cy={cy} r={R * c} fill="none" stroke="#1e3a5f" strokeWidth="1" strokeDasharray="3 3" />)}
        {spokes.map(a => {
          const rad = ((a - 90) * Math.PI) / 180;
          return <line key={a} x1={cx} y1={cy} x2={cx + R * Math.cos(rad)} y2={cy + R * Math.sin(rad)} stroke="#1e3a5f" strokeWidth="0.7" />;
        })}
        <path d={path} fill="rgba(34,211,238,0.18)" stroke="#22d3ee" strokeWidth="2.2" strokeLinejoin="round" />
        <circle cx={cx} cy={cy} r="4" fill="#a3e635" />
        <text x={cx} y={cy - R - 8} textAnchor="middle" fill="#94a3b8" fontSize="9">0°</text>
        <text x={cx} y={cy + R + 14} textAnchor="middle" fill="#94a3b8" fontSize="9">180°</text>
        <text x={cx - R - 8} y={cy + 3} textAnchor="middle" fill="#94a3b8" fontSize="9">270°</text>
        <text x={cx + R + 8} y={cy + 3} textAnchor="middle" fill="#94a3b8" fontSize="9">90°</text>
      </svg>
      <div className="mt-2 flex gap-4 text-[11px] text-slate-400">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-cyan-400" /> Main Lobe</span>
        <span>Peak: <b className="text-cyan-300">{gain.toFixed(1)} dBi</b></span>
      </div>
    </div>
  );
}

// ---------- Smith Chart ----------
export function SmithChart({ real, imag, zinR, zinX }: { real: number; imag: number; zinR?: number; zinX?: number }) {
  const cx = 110, cy = 110, R = 90;
  // Clamp the reflection-coefficient point onto the chart (|Γ| ≤ 1) so it
  // can never be drawn outside the circle.
  const mag = Math.hypot(real, imag);
  const scale = mag > 1 ? 1 / mag : 1;
  const px = cx + real * scale * R;
  const py = cy - imag * scale * R;
  return (
    <svg viewBox="0 0 220 220" className="w-full max-w-[220px]">
      <circle cx={cx} cy={cy} r={R} fill="#0b1220" stroke="#334155" strokeWidth="1.5" />
      <circle cx={cx} cy={cy} r={R * 0.5} fill="none" stroke="#1e3a5f" strokeDasharray="3 3" />
      <line x1={cx - R} y1={cy} x2={cx + R} y2={cy} stroke="#1e3a5f" />
      <line x1={cx} y1={cy - R} x2={cx} y2={cy + R} stroke="#1e3a5f" />
      <circle cx={cx} cy={cy} r={R * 0.33} fill="none" stroke="#1e3a5f" />
      <circle cx={cx + R * 0.5} cy={cy} r={R * 0.5} fill="none" stroke="#1e3a5f" />
      <circle cx={px} cy={py} r="7" fill="#f59e0b" stroke="#fff" strokeWidth="1.5" />
      <line x1={cx} y1={cy} x2={px} y2={py} stroke="#f59e0b" strokeWidth="1.5" strokeDasharray="4 2" />
      <text x={cx} y={cy + 4} textAnchor="middle" fill="#64748b" fontSize="8">50Ω</text>
      <text x={px} y={py - 12} textAnchor="middle" fill="#fbbf24" fontSize="9" fontWeight="700">
        {zinR !== undefined && zinX !== undefined ? `${zinR.toFixed(0)}${zinX >= 0 ? "+" : ""}${zinX.toFixed(0)}j Ω` : `${real.toFixed(2)}${imag >= 0 ? "+" : ""}${imag.toFixed(2)}j`}
      </text>
    </svg>
  );
}

// ---------- Viridis-ish color map ----------
function viridis(t: number) {
  const stops: number[][] = [[68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]];
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.floor(x), f = x - i;
  const a = stops[i], b = stops[Math.min(i + 1, stops.length - 1)];
  const c = a.map((v, k) => Math.round(v + (b[k] - v) * f));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

// ---------- 3D Pattern Heatmap (theta x phi canvas) ----------
export function PatternHeatmap({ heatmap, gain }: { heatmap: { thetas: number[]; phis: number[]; values: number[][] }; gain: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const tN = heatmap.thetas.length, pN = heatmap.phis.length;
    const W = 640, H = 300;
    canvas.width = W; canvas.height = H;
    let max = 0;
    heatmap.values.forEach(r => r.forEach(v => { if (v > max) max = v; }));
    for (let ti = 0; ti < tN; ti++) {
      for (let pi = 0; pi < pN; pi++) {
        const v = heatmap.values[ti][pi] / (max || 1);
        ctx.fillStyle = viridis(v);
        ctx.fillRect((pi / pN) * W, (ti / tN) * H, W / pN + 1, H / tN + 1);
      }
    }
    // grid overlay
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    for (let p = 0; p <= 8; p++) { ctx.beginPath(); ctx.moveTo((p / 8) * W, 0); ctx.lineTo((p / 8) * W, H); ctx.stroke(); }
    for (let t = 0; t <= 6; t++) { ctx.beginPath(); ctx.moveTo(0, (t / 6) * H); ctx.lineTo(W, (t / 6) * H); ctx.stroke(); }
  }, [heatmap]);
  return (
    <div>
      <canvas ref={ref} className="h-auto w-full rounded-xl border border-[#1e2d4a]" style={{ aspectRatio: "640 / 300" }} />
      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
        <span>φ: 0° → 360° (x) • θ: 0° → 180° (y)</span>
        <span className="flex items-center gap-2">
          <span className="flex h-2 w-24 rounded-full" style={{ background: "linear-gradient(90deg,#440154,#3b528b,#21918c,#5ec962,#fde725)" }} />
          <span>-30 dB → {gain.toFixed(1)} dBi</span>
        </span>
      </div>
    </div>
  );
}

// ---------- Stat Card ----------
export function StatCard({ label, value, sub, icon: Icon, color }: { label: string; value: string; sub: string; icon: React.ComponentType<{ className?: string }>; color: string }) {
  return (
    <div className="glass rounded-2xl p-4 card-hover">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-[11px] uppercase tracking-widest text-slate-400">{label}</p>
          <p className="mt-1 text-2xl font-bold text-white">{value}</p>
          <p className="mt-0.5 text-xs text-slate-400">{sub}</p>
        </div>
        <div className={`rounded-xl p-2.5 ${color}`}><Icon className="h-5 w-5" /></div>
      </div>
    </div>
  );
}
