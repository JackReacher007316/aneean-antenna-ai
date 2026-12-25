"use client";

import { useRef, type ReactNode } from "react";
import { Download } from "lucide-react";
import type { FarfieldData, SParamData } from "@/lib/matlabStyle";
import { saveSvg } from "./ui";

export function MatlabWindow({
  title,
  children,
  downloadName,
}: {
  title: string;
  children: ReactNode;
  downloadName?: string;
}) {
  const frame = useRef<HTMLDivElement>(null);
  return (
    <div className="panel report-figure" ref={frame}>
      <div className="input-row">
        <h2>{title}</h2>
        <button
          type="button"
          className="btn small-btn"
          onClick={() => {
            const svg = frame.current?.querySelector("svg[data-plot]") as SVGSVGElement | null;
            if (svg) saveSvg(svg, downloadName || "Novaa Antenna-figure.png");
          }}
        >
          <Download />
          Export PNG
        </button>
      </div>
      {children}
    </div>
  );
}
export function SParamFigure({ d, label }: { d: SParamData; label?: string }) {
  const traces = d.curves.filter((c) => c.plotted),
    x0 = 68,
    x1 = 683,
    y0 = 62,
    y1 = 396;
  const max = Math.max(
    0,
    ...traces.map((c) => 5 * Math.ceil(c.values.reduce((a, b) => Math.max(a, b), 0) / 5)),
  );
  const min = Math.min(
    -40,
    ...traces.map((c) => 5 * Math.floor(c.values.reduce((a, b) => Math.min(a, b), 0) / 5)),
  );
  const X = (f: number) => x0 + ((f - d.fStart) / (d.fStop - d.fStart || 1)) * (x1 - x0),
    Y = (n: number) => y0 + ((max - n) / (max - min)) * (y1 - y0);
  return (
    <svg data-plot="true" viewBox="0 0 800 480" fontFamily="Arial, sans-serif" fill="#222" fontSize={13}>
      <rect width={800} height={480} fill="white" />
      <text x={375} y={39} fontSize="18" fontWeight="bold" textAnchor="middle">
        S-Parameters [Magnitude in dB]
      </text>
      {Array.from({ length: 9 }, (_, i) => {
        const v = max - (i * (max - min)) / 8;
        const f = d.fStart + (i * (d.fStop - d.fStart)) / 8;
        return (
          <g key={i}>
            <path
              d={`M${X(f)} ${y0}V${y1}M${x0} ${Y(v)}H${x1}`}
              stroke="#95999e"
              strokeDasharray="2 4"
              fill="none"
            />
            <text x={x0 - 8} y={Y(v) + 4} textAnchor="end">
              {+v.toFixed(1)}
            </text>
            <text x={X(f)} y={y1 + 18} textAnchor="middle">
              {+f.toPrecision(5)}
            </text>
          </g>
        );
      })}
      <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill="none" stroke="#222" />
      {traces.map((c, i) => (
        <g key={c.name}>
          <polyline
            points={c.values.map((v, j) => `${X(d.freqs[j]).toFixed(2)},${Y(v).toFixed(2)}`).join(" ")}
            fill="none"
            stroke={c.color}
            strokeWidth={2}
            strokeLinejoin="round"
          />
          <path d={`M704 ${y0 + 20 + 28 * i}h24`} stroke={c.color} strokeWidth={2} />
          <text x="736" y={y0 + 25 + 28 * i} fill={c.color} fontSize={15}>
            {c.name}
          </text>
        </g>
      ))}
      <text x={375} y={440} textAnchor="middle" fontSize="15">
        Frequency / GHz
      </text>
      <text transform="translate(20 230) rotate(-90)" textAnchor="middle" fontSize="15">
        dB
      </text>
      <text x={400} y={466} textAnchor="middle" fill="#666">
        {label}
      </text>
    </svg>
  );
}
export function FarfieldFigure({ d, label }: { d: FarfieldData; label?: string }) {
  const top = Math.ceil(d.mainLobeDb / 5) * 5,
    bottom = top - 30;
  const x = 285,
    y = 291,
    R = 208;
  const pos = (t: number, r: number) => [
    x + Math.sin((t * Math.PI) / 180) * r,
    y - Math.cos((t * Math.PI) / 180) * r,
  ];
  const radius = (db: number) => Math.max(0, ((db - bottom) * R) / (top - bottom));
  const lines = [
    `Frequency = ${d.freqGhz} GHz`,
    `Main lobe = ${d.mainLobeDb.toFixed(2)} dBi`,
    `Direction = ${d.mainLobeDir.toFixed(1)}°`,
    Number.isFinite(d.beamwidth) ? `3 dB width ≈ ${d.beamwidth.toFixed(1)}°` : "3 dB width = —",
    `Side lobe level = ${Number.isFinite(d.sideLobe) ? `${d.sideLobe.toFixed(1)} dB` : "—"}`,
  ];
  return (
    <svg data-plot="true" viewBox="0 0 800 570" fill="#222" fontFamily="Arial, sans-serif" fontSize={14}>
      <rect width="800" height="570" fill="white" />
      <text x={400} y={34} fontWeight="bold" textAnchor="middle" fontSize="19">
        Farfield {d.quantity} Abs (Phi={d.phi})
      </text>
      {Array.from({ length: 7 }, (_, i) => (
        <g key={i}>
          <circle
            cx={x}
            cy={y}
            r={(R * i) / 6}
            fill="none"
            stroke="#b8bbc0"
            strokeDasharray={i === 6 ? undefined : "7 5"}
          />
          <text x={x + 6} y={y - (R * i) / 6 + 6}>
            {bottom + i * 5}
          </text>
        </g>
      ))}
      {Array.from({ length: 12 }, (_, i) => {
        const [px, py] = pos(i * 30, R),
          [tx, ty] = pos(i * 30, R + 20);
        return (
          <g key={i}>
            <path d={`M${x} ${y}L${px} ${py}`} stroke="#babcc1" strokeDasharray="7 5" />
            <text x={tx} y={ty + 4} textAnchor="middle">
              {Math.min(i * 30, 360 - i * 30)}
            </text>
          </g>
        );
      })}
      <circle cx={x} cy={y} r={radius(d.mainLobeDb - 3)} fill="none" stroke="#879533" strokeWidth="1.7" />
      <polyline
        points={d.points.map((p) => pos(p.theta, radius(p.db)).join(",")).join(" ")}
        fill="none"
        stroke="#de2219"
        strokeWidth={2.2}
      />
      {(Number.isFinite(d.beamwidth) ? [0, -1, 1] : [0]).map((a) => (
        <path
          key={a}
          stroke={a ? "#349cee" : "#102bcc"}
          strokeWidth={2.2}
          d={`M${x} ${y} L${pos(d.mainLobeDir + (a * (d.beamwidth || 0)) / 2, R).join(" ")}`}
        />
      ))}
      <rect x={529} y={220} width={253} height={143} fill="#fff" stroke="#777" />
      {lines.map((line, i) => (
        <text key={i} x={545} y={246 + 25 * i}>
          {line}
        </text>
      ))}
      <line x1={542} x2={573} y1={196} y2={196} stroke="#de2219" strokeWidth={2.3} />
      <text x="584" y="201">
        {d.port} · φ = {d.phi}°
      </text>
      <text x={400} y={553} textAnchor="middle" fill="#666">
        {label}
      </text>
    </svg>
  );
}
