"use client";

import { useRef } from "react";

import type { FarfieldData, SParamData, SpecRow } from "@/lib/matlabStyle";

function downloadPng(svg: SVGSVGElement | null, name: string) {
  if (!svg) return;
  try {
    const s = new XMLSerializer().serializeToString(svg);
    const url = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(s)));
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      const vb = svg.viewBox.baseVal;
      c.width = (vb.width || 800) * 2; c.height = (vb.height || 600) * 2;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const a = document.createElement("a");
      a.href = c.toDataURL("image/png"); a.download = name; a.click();
    };
    img.src = url;
  } catch {}
}

/** MATLAB figure-window chrome: yellow title bar + blue menu bar + white figure area */
export function MatlabWindow({ title, children, onDownload, downloadName }: {
  title: string; children: React.ReactNode; onDownload?: boolean; downloadName?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div className="overflow-hidden rounded-lg border border-slate-400/60 shadow-lg">
      <div className="flex items-center gap-2 bg-[#f5a800] px-3 py-1.5">
        <span className="text-[13px] font-semibold text-[#1a1a1a]">▫ {title}</span>
        <span className="ml-auto flex items-center gap-3 text-[12px] text-[#3a3a3a]">
          <span>—</span><span>▢</span><span>✕</span>
        </span>
      </div>
      <div className="flex items-center gap-5 bg-[#0b3d91] px-4 py-1.5 text-[11px] font-semibold tracking-wide text-white">
        <span>FIGURE</span><span>FORMAT</span><span>TOOLS</span><span>LAYOUT</span>
        <span className="ml-auto flex gap-1.5">
          {["💾", "↶", "↷", "?"].map((i, k) => <span key={k} className="rounded bg-white/15 px-1.5">{i}</span>)}
        </span>
      </div>
      <div ref={ref} className="bg-white p-2">
        {children}
      </div>
      <div className="flex items-center justify-between bg-[#eef1f5] px-3 py-1.5 text-[11px] text-slate-600">
        <span>MATLAB R2024b — Antenna Toolbox figure export</span>
        <button onClick={() => downloadPng(ref.current?.querySelector("svg") ?? null, downloadName || "matlab_figure.png")}
          className="rounded bg-[#0b3d91] px-2.5 py-1 font-bold text-white hover:bg-[#0a357f]">
          ⬇ Export PNG
        </button>
      </div>
      {onDownload && null}
    </div>
  );
}

/** CST-style Farfield Directivity polar plot (dB radial scale, main lobe + 3dB markers) */
export function FarfieldFigure({ d, label }: { d: FarfieldData; label?: string }) {
  const cx = 400, cy = 330, R = 250;
  const rOf = (db: number) => Math.max(0, Math.min(R, ((20 + db) / 20) * R));
  const pos = (theta: number, r: number) => {
    const a = (theta * Math.PI) / 180;
    return [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  };
  const path = d.points.map((p, i) => { const [x, y] = pos(p.theta, rOf(p.db)); return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`; }).join(" ");
  const ang = [0, 30, 60, 90, 120, 150, 180];
  const lobes = [0, -5, -10, -15, -20];
  const bwA = [d.mainLobeDir - d.beamwidth / 2, d.mainLobeDir + d.beamwidth / 2];
  return (
    <svg viewBox="0 0 800 660" className="w-full" style={{ background: "#fff" }}>
      <text x={400} y={34} textAnchor="middle" fontSize="19" fontWeight="700" fill="#111">Farfield {d.quantity} Abs (Phi={d.phi})</text>
      <text x={110} y={190} fontSize="15" fill="#111">Phi= {d.phi}</text>
      <text x={405} y={150} fontSize="14" fill="#111">Phi={d.phi === 0 ? "180" : "270"}</text>

      {/* rings */}
      {lobes.map(db => (
        <circle key={db} cx={cx} cy={cy} r={rOf(db)} fill="none"
          stroke={db === 0 ? "#b0b0b0" : "#d5d5d5"} strokeWidth={db === 0 ? 1.3 : 1}
          strokeDasharray={db === 0 ? undefined : "5 4"} />
      ))}
      {/* radial spokes */}
      {Array.from({ length: 24 }, (_, i) => i * 15).map(t => {
        const [x, y] = pos(t, R);
        return <line key={t} x1={cx} y1={cy} x2={x} y2={y} stroke="#e2e2e2" strokeWidth="0.8" strokeDasharray="4 4" />;
      })}
      {/* 3 dB olive circle */}
      <circle cx={cx} cy={cy} r={rOf(-4.5)} fill="none" stroke="#7f8f2e" strokeWidth="1.8" />

      {/* dB tick labels along vertical axis */}
      <text x={cx + 7} y={cy - R + 14} fontSize="13" fill="#333">0</text>
      {lobes.slice(1).map(db => (
        <text key={db} x={cx + 7} y={cy - rOf(db) + 5} fontSize="13" fill="#333">{db}</text>
      ))}
      <text x={cx + 62} y={cy - R + 26} fontSize="13" fill="#333">0</text>

      {/* angular labels */}
      {ang.map(a => {
        const [x, y] = pos(a, R + 26);
        return <text key={a} x={x} y={y + 5} textAnchor="middle" fontSize="14" fill="#111">{a}</text>;
      })}
      {ang.slice(1, 6).map(a => {
        const [x, y] = pos(360 - a, R + 26);
        return <text key={`m${a}`} x={x} y={y + 5} textAnchor="middle" fontSize="14" fill="#111">{a}</text>;
      })}

      {/* beamwidth + main lobe direction markers */}
      <line x1={cx} y1={cy} x2={pos(d.mainLobeDir, R)[0]} y2={pos(d.mainLobeDir, R)[1]} stroke="#0000cc" strokeWidth="3" />
      {bwA.map((a, i) => {
        const [x, y] = pos(a, R);
        return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="#4d9dff" strokeWidth="3" />;
      })}

      {/* pattern trace */}
      <path d={path} fill="none" stroke="#e10600" strokeWidth="2.4" />

      {/* legend */}
      <rect x={545} y={70} width={228} height={38} fill="#fff" stroke="#333" strokeWidth="1" />
      <line x1={557} y1={89} x2={607} y2={89} stroke="#e10600" strokeWidth="2.6" />
      <text x={615} y={94} fontSize="14" fill="#111">farfield (f={d.freqGhz.toFixed(2)}) [1]</text>

      {/* info box */}
      <rect x={452} y={392} width={330} height={124} fill="#fff" stroke="#333" strokeWidth="1.2" />
      {[
        `Frequency = ${d.freqGhz.toFixed(2)} GHz`,
        `Main lobe magnitude =  ${d.mainLobeDb.toFixed(2)} dBi`,
        `Main lobe direction = ${d.mainLobeDir.toFixed(1)} deg.`,
        `Angular width (3 dB) = ${d.beamwidth.toFixed(1)} deg.`,
        `Side lobe level = ${d.sideLobe.toFixed(1)} dB`,
      ].map((t, i) => <text key={i} x={466} y={418 + i * 22} fontSize="15" fill="#111">{t}</text>)}

      {label && <text x={400} y={645} textAnchor="middle" fontSize="13" fill="#555">{label}</text>}
    </svg>
  );
}

/** CST-style S-Parameters [Magnitude in dB] cartesian figure */
export function SParamFigure({ d, label }: { d: SParamData; label?: string }) {
  const x0 = 84, x1 = 660, y0 = 66, y1 = 470;
  const fMin = d.fStart, fMax = d.fStop, dbMax = 0, dbMin = -40;
  const fSpan = fMax - fMin || 1;
  const X = (f: number) => x0 + ((f - fMin) / fSpan) * (x1 - x0);
  const Y = (db: number) => y0 + ((dbMax - Math.max(dbMin, Math.min(dbMax, db))) / (dbMax - dbMin)) * (y1 - y0);
  const p = (vals: number[]) => vals.map((v, i) => `${i === 0 ? "M" : "L"}${X(d.freqs[i]).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  const xTicks = 11, yTicks = 9;
  return (
    <svg viewBox="0 0 800 520" className="w-full" style={{ background: "#fff" }}>
      <text x={372} y={40} textAnchor="middle" fontSize="19" fontWeight="700" fill="#111">S-Parameters [Magnitude in dB]</text>
      {/* grid */}
      {Array.from({ length: xTicks }, (_, i) => {
        const f = fMin + ((fMax - fMin) * i) / (xTicks - 1); const x = X(f);
        return (
          <g key={i}>
            <line x1={x} y1={y0} x2={x} y2={y1} stroke="#555" strokeWidth="0.7" strokeDasharray="2 4" />
            <text x={x} y={y1 + 18} textAnchor="middle" fontSize="13" fill="#111">{f.toFixed(1)}</text>
          </g>
        );
      })}
      {Array.from({ length: yTicks }, (_, i) => {
        const db = dbMin + ((dbMax - dbMin) * i) / (yTicks - 1); const y = Y(db);
        return (
          <g key={i}>
            <line x1={x0} y1={y} x2={x1} y2={y} stroke="#555" strokeWidth="0.7" strokeDasharray="2 4" />
            <text x={x0 - 10} y={y + 5} textAnchor="end" fontSize="13" fill="#111">{db}</text>
          </g>
        );
      })}
      {/* axes box */}
      <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill="none" stroke="#111" strokeWidth="1.3" />
      {/* traces */}
      {d.curves.filter(c => c.plotted).map(c => <path key={c.name} d={p(c.values)} fill="none" stroke={c.color} strokeWidth="2.3" />)}
      {/* axis titles */}
      <text x={(x0 + x1) / 2} y={y1 + 44} textAnchor="middle" fontSize="16" fill="#111">Frequency / GHz</text>
      <text x={26} y={(y0 + y1) / 2} textAnchor="middle" fontSize="16" fill="#111" transform={`rotate(-90 26 ${(y0 + y1) / 2})`}>dB</text>
      {/* legend (CST places it outside right) */}
      {d.curves.map((c, i) => (
        <text key={c.name} x={x1 + 26} y={y0 + 28 + i * 34} fontSize="16" fontWeight="600"
          fill={c.plotted ? c.color : "#9aa4b1"}>{c.name}</text>
      ))}
      {/* fake CST toolbar */}
      <g opacity="0.55">
        {Array.from({ length: 8 }, (_, i) => (
          <rect key={i} x={x1 - 150 + i * 18} y={44} width={14} height={14} rx={2} fill="#c9d1da" stroke="#9aa4b1" strokeWidth="0.6" />
        ))}
      </g>
      {label && <text x={400} y={508} textAnchor="middle" fontSize="13" fill="#555">{label}</text>}
    </svg>
  );
}

/** Dimensions & substrate table (CST-report style) */
export function SpecTable({ rows, title, accent }: { rows: SpecRow[]; title: string; accent?: string }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-[#1e2d4a] bg-white">
      <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
        <h4 className="text-base font-black text-slate-900">{title}</h4>
      </div>
      <table className="w-full text-sm">
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={i % 2 ? "bg-slate-50/70" : "bg-white"}>
              <td className="w-[46%] border-b border-slate-100 px-5 py-2.5 text-slate-700">{r.parameter}</td>
              <td className={`break-words border-b border-slate-100 px-5 py-2.5 font-bold ${r.bold ? "text-cyan-700" : "text-slate-900"}`}>{r.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="bg-slate-50 px-5 py-2 text-[11px] text-slate-500">
        {accent || "Extracted by AntennaVision-YOLO + CST-Parser • cross-checked with transmission-line model"}
      </div>
    </div>
  );
}
