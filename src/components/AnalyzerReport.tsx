"use client";

import { useState } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  Code2,
  Download,
  DraftingCompass,
  FileChartColumn,
  Loader2,
  Sparkles,
  Wand2,
} from "lucide-react";
import type { Tool } from "@/app/page";
import { db, downloadText, fileSlug, ghz, materialOf, type Design, type Results } from "@/lib/studio";
import type { TouchstoneResult } from "@/lib/touchstone";
import type { VisionInsight } from "@/lib/models";
import { buildMatlabFromTouchstone } from "@/lib/bridgeClient";
import { plotScript } from "@/lib/exports";
import { FieldViewer } from "./FieldViewer";
import { ResponseChart } from "./ResponseChart";
import { PanelHeading, Segment } from "./ui";
import { NetworkPlots, ReferenceFigures } from "./NetworkPlots";
import { Insights } from "./Simulation";

export type Report = {
  source: "sweep" | "reference";
  fileName: string;
  fileType: string;
  id?: number;
  fileSize: number;
  detectedFreq: number;
  bandwidthGhz: number;
  s11: number;
  vswr: number;
  design: Design;
  antennaType: string;
  freqHint?: number;
  typeHint?: string;
  model: Results | null;
  touchstone: TouchstoneResult | null;
};

interface Props {
  file: File;
  onAsk: (design: Design, result: Results) => void;
  preview?: string;
  sample: boolean;
  report: Report;
  onDesign: (d: Design) => void;
  onTool: (t: Tool, script?: string, project?: File) => void;
  onModels: () => void;
}
export default function AnalyzerReport({
  report: r,
  preview,
  file,
  sample,
  onAsk,
  onDesign,
  onTool,
  onModels,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [needsKey, setNeedsKey] = useState(false);
  const [vision, setVision] = useState<VisionInsight | null>(null);
  const [error, setError] = useState("");
  const [section, setSection] = useState<"response" | "pattern" | "network" | "figures">("response");
  const [assumptions, setAssumptions] = useState(false);
  const { design: d, model: m, touchstone: ts } = r;
  const material = materialOf(d.substrate);
  const script = /\.m$/i.test(file.name),
    cst = /\.(cst|bas)$/i.test(file.name);
  const plotScriptInMatlab = async () => {
    if (script && file.size > 1000000) {
      setError("Use a MATLAB script under 1 MB.");
      return;
    }
    const code = script
      ? await file.text()
      : ts
        ? buildMatlabFromTouchstone(ts, file.name)
        : plotScript(m!, "matlab");
    onTool("matlab", code);
  };
  const review = async () => {
    if (!preview || !m) return;
    setLoading(true);
    setError("");
    setNeedsKey(false);
    try {
      const status = await fetch("/api/models").then((res) => res.json());
      if (!status.glm?.hasKey && !status.openrouter?.hasKey) {
        setNeedsKey(true);
        return;
      }
      const img = new Image();
      img.src = preview;
      await img.decode();
      const scale = Math.min(1, 1400 / Math.max(img.width, img.height)),
        canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const res = await fetch("/api/models/vision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: file.name,
          imageDataUrl: canvas.toDataURL("image/jpeg", 0.92),
          detectedFreq: r.detectedFreq,
          patchL: m.patch.L,
          patchW: m.patch.W,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.glmLive)
        throw Error("Vision review didn’t return a result. Check the GLM connection.");
      setVision(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Vision review unavailable.");
    } finally {
      setLoading(false);
    }
  };
  const actions: [["response", string], ...["pattern" | "network" | "figures", string][]] = [
    ["response", "Overview"],
  ];
  if (m) actions.push(["pattern", "Radiation"]);
  if (m || ts?.points[0]?.phase !== undefined) actions.push(["network", "Impedance"]);
  actions.push(["figures", "Report figures"]);
  const valid = r.detectedFreq >= 0.1 && r.detectedFreq <= 40;
  return (
    <>
      <section className="panel block-panel file-summary">
        <div className="input-row">
          <h2>{r.fileName}</h2>
          <span className={`tag ${ts ? "ok" : "warn"}`}>
            {sample ? "Sample sweep" : ts ? "Imported sweep" : "Model preview"}
          </span>
        </div>
        {ts ? (
          <p>
            {ts.points.length.toLocaleString()} samples · {ts.ports} port{ts.ports === 1 ? "" : "s"} ·{" "}
            {ts.refZ} Ω reference
            {ts.partialBand ? " · Partial bandwidth: sweep ends before a −10 dB crossing" : ""}
          </p>
        ) : (
          <p>
            {r.antennaType} at {ghz(d.frequencyGhz)} GHz · {d.substrate}.{" "}
            {r.typeHint || r.freqHint ? "Based on filename hints and" : "Based on"} your current Studio setup —{" "}
            <strong>this preview updates live</strong> when you change frequency, substrate or antenna type in
            Studio. The graphs are model estimates, not measurements from this {preview ? "image" : "file"}: a
            photo contains no S11 data. For measured values from your own design, upload a sweep exported from
            CST / HFSS / a VNA (CSV or Touchstone).
          </p>
        )}
        <div className="action-row">
          <button className="btn small-btn" onClick={() => onDesign(d)}>
            <DraftingCompass />
            Open in Designer
          </button>
          {cst ? (
            <button
              className="btn small-btn"
              onClick={() => onTool("cst", undefined, /\.cst$/i.test(file.name) ? file : undefined)}
            >
              <ArrowUpRight />
              {/\.cst$/i.test(file.name) ? "Open in CST Studio" : "CST connection"}
            </button>
          ) : (
            <button className="btn small-btn" onClick={plotScriptInMatlab}>
              <Code2 />
              {script ? "Load script" : "Plot"} in MATLAB
            </button>
          )}
          <button
            className="btn small-btn"
            onClick={() =>
              downloadText(
                `${fileSlug(file.name)}-report.json`,
                JSON.stringify({ application: "Ram Antenna", report: r, vision }, null, 2),
                "application/json",
              )
            }
          >
            <Download />
            Report
          </button>
        </div>
        {!valid && (
          <p className="form-note">
            The minimum is outside Studio’s design range. Designer will retain the current frequency.
          </p>
        )}
        {ts?.points.some((p) => p.vswr < 1) && (
          <p className="form-note">
            VSWR is unavailable for this sweep because one or more reflection magnitudes are at or above 0 dB.
          </p>
        )}
        {error && <p className="error-message">{error}</p>}
      </section>
      {/\.cst$/i.test(file.name) && !ts && (
        <div className="panel block-panel help-copy">
          <h2>CST project file — measured values need an export or a solver run</h2>
          <p>
            A .cst file is CST&apos;s binary project format: a browser cannot read solver results out of it, so
            the numbers above are Studio model estimates, not your CST simulation.
          </p>
          <p>
            <strong>Option A — export from CST (fastest):</strong> right-click the 1D result{" "}
            <em>S-Parameters</em> (or the S1,1 curve) in CST → Export → ASCII or Touchstone (.csv / .txt /
            .s1p), then upload that exported file here. You&apos;ll get the measured curve with its exact
            minimum, bandwidth and VSWR from your own simulation.
          </p>
          <p>
            <strong>Option B — run CST from here:</strong> use “Open in CST Studio” above to run this project
            through the desktop bridge on your PC; the real solver curve and figures come back here.
          </p>
        </div>
      )}
      {preview && (
        <section className="panel vision-card">
          <PanelHeading title="Image Review" icon={Sparkles}>
            <button className="link-btn" onClick={review} disabled={loading}>
              {loading ? <Loader2 className="spinning" size={16} /> : <Wand2 size={15} />}Review image
            </button>
          </PanelHeading>
          <div className="help-copy">
            {!vision && !needsKey && (
              <p>
                Optional: send a resized image to GLM for visual review. If connected, Kimi reviews the
                observations. A photo alone cannot determine S11 or gain.
              </p>
            )}
            {needsKey && (
              <p>
                Vision requires a connected cloud model.{" "}
                <button onClick={onModels} className="link-btn">
                  Configure models <ChevronRight size={15} />
                </button>
              </p>
            )}
            {vision && (
              <>
                <h3>{vision.antennaTypeDetected}</h3>
                <p>{vision.appearanceSummary}</p>
                <p>{vision.visibleFeatures.join(" · ")}</p>
                <p>
                  Feed: {vision.portsAndFeed} · Substrate: {vision.substrateGuess}
                </p>
                {vision.kimiLive && (
                  <>
                    <h3>Kimi review</h3>
                    <p>{vision.kimiReview}</p>
                    {vision.kimiSuggestions.map((v, i) => (
                      <p key={i}>{v}</p>
                    ))}
                  </>
                )}
              </>
            )}
          </div>
        </section>
      )}
      <div className="report-tabs">
        <Segment items={actions} value={section} onChange={setSection} label="Analysis section" />
      </div>
      {section === "response" && (
        <>
          <div className="panel report-stats field-metrics">
            {[
              ["Minimum S11", db(r.s11), "dB"],
              ["Frequency", ghz(r.detectedFreq), "GHz"],
              ["VSWR", r.vswr ? r.vswr.toFixed(3) : "—", ""],
              [
                "−10 dB bandwidth",
                `${ts?.partialBand ? "≥ " : ""}${Number((r.bandwidthGhz * 1000).toFixed(3))}`,
                "MHz",
              ],
            ].map(([l, v, u]) => (
              <div className="field-metric" key={l}>
                <p>{l}</p>
                <div>
                  {v}
                  <span>{u}</span>
                </div>
              </div>
            ))}
          </div>
          <ResponseChart
            data={ts ? ts.points : m!.s11Curve}
            title={ts ? "S-Parameters" : "Estimated Response"}
            filename={fileSlug(r.fileName)}
          />
          {ts && (
            <div className="panel block-panel help-copy">
              <h2>{ts.minS11 <= -10 ? "Matching band detected" : "No −10 dB match detected"}</h2>
              <p>
                At the lowest S11, approximately {(100 * 10 ** (ts.minS11 / 10)).toFixed(2)}% of incident
                power is reflected.{" "}
                {ts.minS11 <= -10
                  ? "Check both edges of your required band, not just the minimum."
                  : "Tune the feed or matching network, then repeat the sweep."}
              </p>
              <p>
                Radiation, gain and efficiency require far-field data. They can’t be inferred from S11 alone.
              </p>
            </div>
          )}
          {m && (
            <>
              <section className="panel">
                <PanelHeading title="Reference Parameters" icon={FileChartColumn}>
                  <button className="link-btn" onClick={() => setAssumptions(!assumptions)}>
                    {assumptions ? "Hide" : "Show"} details
                  </button>
                </PanelHeading>
                <dl className="spec-list">
                  {[
                    ["Frequency", `${ghz(d.frequencyGhz)} GHz`],
                    ["Antenna", r.antennaType],
                    ["Substrate", `${d.substrate} · εr ${d.dielectric}`],
                    ["Thickness", `${d.thicknessMm} mm`],
                    ["Feed", d.feedType],
                    ["Polarization", d.polarization],
                    ...(assumptions
                      ? [
                          ["Loss tangent", `${material.loss}`],
                          ["Wavelength", `${m.patch.lambda0.toFixed(2)} mm`],
                          ["Directivity", `${m.directivity} dBi`],
                          ["Beamwidth", `${m.beamwidth}°`],
                          ["Gain", `${m.gain} dBi`],
                          ["Efficiency", `${(100 * m.efficiency).toFixed(1)}%`],
                          [
                            "Fractional bandwidth",
                            `${((100 * m.bandwidthGhz) / d.frequencyGhz).toFixed(2)}%`,
                          ],
                          ["Front / back model", `${m.profile.backRatio} dB`],
                          ...(["Array", "Patch"].includes(d.antennaType)
                            ? [
                                ["Patch width", `${m.patch.W.toFixed(2)} mm`],
                                ["Patch length", `${m.patch.L.toFixed(2)} mm`],
                              ]
                            : []),
                        ]
                      : []),
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              </section>
              <Insights current={d} result={m} ask={() => onAsk(d, m)} />
            </>
          )}
        </>
      )}
      {section === "pattern" && m && <FieldViewer result={m} id="reference-view" />}
      {section === "network" && <NetworkPlots result={m} measured={ts} />}
      {section === "figures" && <ReferenceFigures result={m} measured={ts} />}
    </>
  );
}
