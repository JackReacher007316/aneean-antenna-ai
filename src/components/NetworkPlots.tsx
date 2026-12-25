"use client";

import { useState } from "react";
import { CartesianGrid, Line, LineChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, Radio } from "lucide-react";
import type { Sample, TouchstoneResult } from "@/lib/touchstone";
import type { Results } from "@/lib/studio";
import { fieldCut } from "@/lib/radiation";
import { FarfieldFigure, MatlabWindow, SParamFigure } from "./CSTFigures";
import { PanelHeading, Segment } from "./ui";

interface PlotProps {
  result: Results | null;
  measured: TouchstoneResult | null;
}
export function NetworkPlots({ result, measured }: PlotProps) {
  const [graph, setGraph] = useState<"z" | "phase" | "eff">("z");
  const ref = measured?.refZ ?? 50;
  const samples: Sample[] = measured
    ? measured.points
    : result!.s11Curve.map((p) => {
        const rho = result!.smith.real;
        const t =
          ((2 * (p.freq - result!.resonantFreq)) / result!.bandwidthGhz) * Math.sqrt((0.1 - rho * rho) / 0.9);
        const phase = ((Math.atan2(t, rho) - Math.atan(t)) * 180) / Math.PI;
        const real = (ref * (1 + rho)) / (1 - rho),
          imag = (2 * ref * t) / (1 - rho);
        return { ...p, real, imag, phase };
      });
  const pts = samples.map((p) => {
    const scale = 10 ** (p.s11 / 20),
      angle = ((p.phase ?? 0) * Math.PI) / 180;
    const rad = (result?.efficiency ?? 0) * 100;
    return {
      ...p,
      rad,
      total: rad * (1 - scale * scale),
      mag: Math.hypot(p.real || 0, p.imag || 0),
      x: 150 + 130 * scale * Math.cos(angle),
      y: 150 - 130 * scale * Math.sin(angle),
    };
  });
  const middle = pts.reduce((a, b) => (a.s11 < b.s11 ? a : b));
  const options: ["z" | "phase" | "eff", string][] = [
    ["z", "R & X"],
    ["phase", "Phase"],
  ];
  if (result) options.push(["eff", "Efficiency"]);
  return (
    <div className="report-stack">
      <section className="panel">
        <PanelHeading
          title={
            graph === "eff" ? "Efficiency (%)" : graph === "phase" ? "S11 Phase (°)" : "Input Impedance (Ω)"
          }
          icon={Activity}
        >
          <Segment label="Electrical plots" value={graph} onChange={setGraph} items={options} />
        </PanelHeading>
        <div className="network-chart">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={pts} margin={{ left: -12, right: 12, top: 4, bottom: 0 }}>
              <CartesianGrid stroke="#343539" strokeDasharray="4 4" />
              <XAxis
                type="number"
                dataKey="freq"
                tickFormatter={(x) => `${Number(x.toFixed(4))}`}
                domain={["dataMin", "dataMax"]}
                unit=" GHz"
                stroke="#9899a1"
                fontSize={11}
              />
              <YAxis stroke="#9899a1" fontSize={11} domain={graph === "eff" ? [0, 100] : ["auto", "auto"]} />
              <Tooltip
                contentStyle={{
                  background: "#1b1d20",
                  border: "1px solid #36383d",
                  borderRadius: 8,
                  fontSize: 12,
                }}
                formatter={(v) => Number(v).toFixed(2)}
              />
              <Legend />
              {graph === "z" ? (
                <>
                  <Line dataKey="real" name="Resistance" stroke="#ff783c" strokeWidth={2} dot={false} />
                  <Line dataKey="imag" name="Reactance" stroke="#61b1ff" strokeWidth={2} dot={false} />
                </>
              ) : graph === "phase" ? (
                <Line dataKey="phase" name="S11 phase" stroke="#ff783c" strokeWidth={2} dot={false} />
              ) : (
                <>
                  <Line dataKey="rad" name="Nominal radiation" stroke="#61b1ff" strokeWidth={2} dot={false} />
                  <Line dataKey="total" name="Total" stroke="#ff783c" strokeWidth={2} dot={false} />
                </>
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>
      <section className="panel">
        <PanelHeading title="Smith Chart" icon={Radio} />
        <div className="smith-plot">
          <svg
            width="300"
            height="300"
            viewBox="0 0 300 300"
            role="img"
            aria-label="Reflection coefficient on Smith grid"
          >
            <defs>
              <clipPath id="smith-domain">
                <circle cx="150" cy="150" r="130" />
              </clipPath>
            </defs>
            <circle cx="150" cy="150" r="130" stroke="#81848b" fill="#101114" />
            <g clipPath="url(#smith-domain)">
              <path stroke="#40454d" d="M20 150H280" />
              {[0.2, 0.5, 1, 2, 5].map((x) => (
                <g key={x} stroke="#3c444c" fill="none">
                  <circle cx={280 - 130 / (1 + x)} cy="150" r={130 / (1 + x)} />
                  <circle cx="280" cy={150 + 130 / x} r={130 / x} />
                  <circle cx="280" cy={150 - 130 / x} r={130 / x} />
                </g>
              ))}
              <polyline
                fill="none"
                stroke="#ff783c"
                strokeWidth="2"
                points={pts.map((p) => `${p.x},${p.y}`).join(" ")}
              />
              <circle cx={middle.x} cy={middle.y} r="4" fill="#ff783c" stroke="white" />
            </g>
          </svg>
          <div className="help-copy">
            <h3>
              {middle.freq} GHz · {ref} Ω reference
            </h3>
            <p>
              Input impedance:{" "}
              {middle.real !== undefined && middle.imag !== undefined
                ? `${middle.real.toFixed(2)} ${middle.imag < 0 ? "−" : "+"} j${Math.abs(middle.imag).toFixed(2)} Ω`
                : "out of range"}
            </p>
            <p>
              Reflection coefficient: {(10 ** (middle.s11 / 20)).toFixed(3)} ∠ {middle.phase?.toFixed(1)}°
            </p>
            <p>
              The marker shows minimum S11. The center represents a perfect match to the reference impedance.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
export function ReferenceFigures({ result, measured }: PlotProps) {
  const data = measured?.points || result!.s11Curve;
  const freqs = data.map((p) => p.freq);
  const curves = (["s11", "s21", "s12", "s22"] as const)
    .map((k, i) => ({
      name: `S${k[1]},${k[2]}`,
      color: ["#dc291e", "#109744", "#2142cf", "#ef8d05"][i],
      plotted: data[0][k as keyof (typeof data)[0]] != null,
      values: data.map((p: Sample) => p[k] ?? 0),
    }))
    .filter((row) => row.plotted);
  const label = result ? "Analytical preview · Novaa Antenna" : "Imported network data · Novaa Antenna";
  return (
    <div className="report-stack">
      <MatlabWindow title="S-Parameters" downloadName="Novaa Antenna-S-parameters.png">
        <SParamFigure
          d={{
            freqs,
            fStart: freqs[0],
            fStop: freqs.at(-1)!,
            curves,
            resonance1: 0,
            resonance2: 0,
            minS11: 0,
            minS22: 0,
          }}
          label={label}
        />
      </MatlabWindow>
      {result &&
        [90, 0].map((plane) => {
          const points = fieldCut(result.profile, plane).map((p) => ({
            ...p,
            theta: p.angle,
            db: p.db + result.directivity - result.gain,
          }));
          const high = points.reduce((a, b) => (b.db > a.db ? b : a));
          const side = (sign: number) => {
            let n = 0;
            while (n < 180 && points[(high.angle + 360 + n * sign) % 360].db >= high.db - 3) n++;
            return n;
          };
          const width = side(1) + side(-1);
          const sidePeaks = points
            .slice(0, 360)
            .filter(
              (p, i) =>
                p.db >= points[(i + 1) % 360].db && p.db > points[(i + 359) % 360].db && i !== high.angle,
            );
          return (
            <MatlabWindow
              key={plane}
              title={`Directivity · φ = ${plane}°`}
              downloadName={`Novaa Antenna-phi${plane}.png`}
            >
              <FarfieldFigure
                d={{
                  points,
                  phi: plane,
                  freqGhz: result.resonantFreq,
                  port: "Port 1",
                  quantity: "Directivity",
                  mainLobeDb: high.db,
                  mainLobeDir: high.theta,
                  beamwidth: width,
                  sideLobe: Math.max(...sidePeaks.map((p) => p.db)) - high.db,
                }}
                label={label}
              />
            </MatlabWindow>
          );
        })}
    </div>
  );
}
