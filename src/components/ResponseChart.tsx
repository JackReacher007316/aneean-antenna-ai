"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Activity, Download, Maximize2, Minimize2 } from "lucide-react";
import { db } from "@/lib/studio";
import { PanelHeading, Segment, saveSvg } from "./ui";

export type Reading = {
  freq: number;
  s11: number;
  vswr: number;
  gain?: number;
  s21?: number;
  s22?: number;
  s12?: number;
};
type Trace = Exclude<keyof Reading, "freq">;
const unit = { s11: "dB", s21: "dB", s22: "dB", s12: "dB", vswr: "", gain: "dBi" };
const names = { s11: "S11", s21: "S21", s22: "S22", s12: "S12", vswr: "VSWR", gain: "Gain" };

export function ResponseChart({
  data,
  filename = "Novaa Antenna-response",
  title = "Frequency Response",
  id,
}: {
  data: Reading[];
  filename?: string;
  title?: string;
  id?: string;
}) {
  const [trace, setTrace] = useState<Trace>("s11");
  const [hover, setHover] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  const ref = useRef<SVGSVGElement>(null);
  const fillId = useId().replace(/:/g, "");
  const [{ width: w, height: h }, setSize] = useState({ width: 720, height: 230 });
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const b = entry.contentRect;
      if (b.width && b.height) setSize({ width: Math.round(b.width), height: Math.round(b.height) });
    });
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!expanded) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpanded(false);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [expanded]);
  const choices = (Object.keys(names) as Trace[])
    .filter(
      (key) =>
        data[0]?.[key] !== undefined &&
        (key !== "vswr" || data.every((p) => Number.isFinite(p.vswr) && p.vswr >= 1)),
    )
    .map((t) => [t, names[t]] as const);
  const selected = choices.some(([id]) => id === trace) ? trace : "s11";
  const color =
    selected === "s11"
      ? "#ff7936"
      : selected === "vswr"
        ? "#66c9ff"
        : selected === "gain"
          ? "#51d8a4"
          : "#b0a2ff";
  const values = data.map((p) => p[selected] ?? 0);
  const lo = values.reduce((a, b) => Math.min(a, b), Infinity),
    hi = values.reduce((a, b) => Math.max(a, b), -Infinity);
  const yMin =
    selected === "vswr"
      ? 1
      : selected === "gain"
        ? Math.floor(lo - 1)
        : Math.floor(Math.min(-15, lo - 1) / 5) * 5;
  const yMax =
    selected === "vswr"
      ? Math.ceil(Math.max(2, hi))
      : selected === "gain"
        ? Math.ceil(hi + 1)
        : Math.ceil(Math.max(0, hi) / 5) * 5;
  const steps = selected[0] === "s" && yMax - yMin <= 35 ? (yMax - yMin) / 5 : 5;
  const ticks = Math.max(3, Math.min(10, Math.floor(w / 80)));
  const start = data[0].freq,
    end = data.at(-1)!.freq;
  const xDigits = end - start < 0.1 ? 4 : end - start < 0.8 ? 3 : 2;
  const x0 = w < 420 ? 34 : 50,
    x1 = w - 26,
    y0 = 16,
    y1 = h - 46;
  const X = (f: number) => x0 + ((x1 - x0) * (f - start)) / (end - start || 1);
  const Y = (v: number) => y0 + ((y1 - y0) * (yMax - v)) / (yMax - yMin || 1);
  const idx =
    hover === null ? values.indexOf(selected === "gain" ? hi : lo) : Math.min(hover, values.length - 1);
  const x = X(data[idx].freq),
    y = Y(values[idx]);
  const path = data
    .map((p, i) => `${i === 0 ? "M" : "L"}${X(p.freq).toFixed(2)} ${Y(values[i]).toFixed(2)}`)
    .join(" ");
  const target = selected === "vswr" ? 2 : selected === "s11" || selected === "s22" ? -10 : null;
  const left = x > w * 0.64;
  const tx = left ? x - 14 : x + 14,
    ty = Math.min(y1 - 9, Math.max(y0 + 18, y - 14));
  const tooltip =
    hover !== null
      ? `${data[idx].freq.toFixed(xDigits + 1)} GHz  ·  ${db(values[idx])} ${unit[selected]}`
      : `${db(values[idx], selected === "s11" ? 1 : 2)} ${unit[selected]}`;
  const tagWidth = tooltip.length * 6.5 + 18;
  return (
    <section className={`panel response-panel${expanded ? " is-expanded" : ""}`}>
      <PanelHeading title={title} icon={Activity}>
        <div className="panel-actions">
          <Segment
            label="Response trace"
            items={choices}
            value={selected}
            onChange={(t) => {
              setHover(null);
              setTrace(t);
            }}
          />
          <div className="actions-divider" />
          <button
            type="button"
            className="icon-btn"
            onClick={() => saveSvg(ref.current!, `${filename}-${selected}.png`)}
            title="Download plot"
            aria-label="Download plot"
          >
            <Download />
          </button>
          <button
            className="icon-btn"
            type="button"
            title="Fullscreen"
            onClick={() => setExpanded(!expanded)}
            aria-label={expanded ? "Close fullscreen" : "Expand frequency chart"}
          >
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
      </PanelHeading>
      <div className="chart-space">
        <svg
          ref={ref}
          tabIndex={0}
          role="img"
          aria-label={`${names[selected]} from ${start} to ${end} GHz. Use the left and right arrow keys to inspect values.`}
          id={id}
          onPointerMove={(e) => {
            const frequency =
              start +
              ((e.clientX - e.currentTarget.getBoundingClientRect().left - x0) / (x1 - x0)) * (end - start);
            let i = 0,
              j = data.length - 1;
            while (i < j) {
              const mid = (i + j) >> 1;
              if (data[mid].freq < frequency) i = mid + 1;
              else j = mid;
            }
            setHover(
              i > 0 && Math.abs(data[i - 1].freq - frequency) < Math.abs(data[i].freq - frequency)
                ? i - 1
                : i,
            );
          }}
          onPointerLeave={() => setHover(null)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              setHover(Math.min(data.length - 1, Math.max(0, idx + (e.key === "ArrowLeft" ? -1 : 1))));
            }
          }}
          viewBox={`0 0 ${w} ${h}`}
          width="100%"
          height="100%"
          fontSize={11.5}
          fontFamily="'Geist Variable',Arial,sans-serif"
          fill="#95979f"
        >
          <defs>
            <linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.21} />
              <stop offset="95%" stopColor={color} stopOpacity={0.007} />
            </linearGradient>
          </defs>
          {Array.from({ length: steps + 1 }, (_, i) => {
            const v = yMax - (i / steps) * (yMax - yMin);
            return (
              <g key={i}>
                <line
                  x1={x0}
                  x2={x1}
                  y1={Y(v)}
                  y2={Y(v)}
                  stroke="#323439"
                  strokeDasharray={i === steps ? undefined : "3 4"}
                />
                <text x={x0 - 10} y={Y(v) + 4} textAnchor="end">
                  {Number(v.toFixed(1))}
                </text>
              </g>
            );
          })}
          {Array.from({ length: ticks + 1 }, (_, i) => {
            const f = start + (i / ticks) * (end - start);
            return (
              <g key={i}>
                <line x1={X(f)} x2={X(f)} y1={y0} y2={y1} stroke="#2c2e33" strokeDasharray="3 4" />
                <text x={X(f)} y={y1 + 20} textAnchor="middle">
                  {Number(f.toFixed(xDigits))}
                </text>
              </g>
            );
          })}
          <text x={(x0 + x1) / 2} textAnchor="middle" y={h - 1} fontSize={12}>
            Frequency (GHz)
          </text>
          {unit[selected] && w > 420 && (
            <text textAnchor="middle" fontSize={12} transform={`translate(12 ${(y0 + y1) / 2}) rotate(-90)`}>
              {unit[selected]}
            </text>
          )}
          <path d={`${path}L${x1} ${y1}L${x0} ${y1}Z`} fill={`url(#${fillId})`} />
          {target !== null && target >= yMin && target <= yMax && (
            <line
              x1={x0}
              x2={x1}
              y1={Y(target)}
              y2={Y(target)}
              stroke="#989ba2"
              strokeOpacity={0.58}
              strokeDasharray="6 5"
            />
          )}
          <path
            d={path}
            stroke={color}
            strokeWidth={2.45}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <line x1={x} x2={x} y1={y0} y2={y} stroke={color} strokeOpacity={0.75} strokeDasharray="4 4" />
          <circle cx={x} cy={y} r={8} fill={color} opacity={0.17} />
          <circle cx={x} cy={y} r={4} fill={color} stroke="#17181b" strokeWidth={1.5} />
          <g
            transform={`translate(${Math.max(0, Math.min(w - tagWidth, tx - (left ? tagWidth : 0)))} ${ty - 15})`}
          >
            <rect width={tagWidth} height="24" rx="5" fill="#222225" stroke={color} strokeOpacity={0.35} />
            <text textAnchor="middle" fontWeight="500" x={tagWidth / 2} y="16" fill={color}>
              {tooltip}
            </text>
          </g>
        </svg>
      </div>
    </section>
  );
}
