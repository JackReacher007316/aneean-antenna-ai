"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  ChevronUp,
  Box,
  ChartNoAxesCombined,
  Download,
  FileCode2,
  Loader2,
  Play,
  Terminal,
  Upload,
  X,
} from "lucide-react";
import {
  buildAntennaToolboxScript,
  buildMatlabFromCST,
  type LinkTarget,
  type RunResult,
} from "@/lib/bridgeClient";
import { downloadText, ghz, materialOf, type Design, type Results } from "@/lib/studio";
import { plotScript } from "@/lib/exports";
import { FarfieldFigure, MatlabWindow, SParamFigure } from "./CSTFigures";
import { ConnectionCard, SolverMark } from "./SolverLink";
import { DropMenu, Modal, SelectField } from "./ui";
import { isBusy, type Desktop } from "./useDesktop";

type BaseProps = { desktop: Desktop; open: (s: LinkTarget) => void; design: Design; result: Results };
export type CSTSource = { path: string; file?: File };
type MatlabProps = BaseProps & { sourceCode?: string; setScript: (s: string) => void; workDir?: string };

export function MatlabPanel({ desktop, open, design, result, sourceCode, setScript, workDir }: MatlabProps) {
  const device = desktop.devices.matlab;
  const running = device.phase === "running";
  const preview = plotScript(result, "matlab");
  const template = buildAntennaToolboxScript(
    design.frequencyGhz,
    design.dielectric,
    design.thicknessMm,
    result.patch.L,
    result.patch.W,
    materialOf(design.substrate).loss,
  );
  const script = sourceCode ?? preview;
  const output = device.output?.submittedScript === script ? device.output : null;
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const run = () => {
    setConfirm(false);
    void desktop.run("matlab", { code: script, timeoutSec: 590, workDir });
  };
  return (
    <div className="report-stack">
      <ConnectionCard id="matlab" desktop={desktop} open={open} />
      <section className="panel block-panel tool-block script-panel">
        <div className="connection-line">
          <div className="panel-title">
            <FileCode2 className="title-icon" size={19} />
            <h2>Script Editor</h2>
          </div>
          <div className="action-row">
            <button
              className="btn small-btn"
              disabled={running}
              onClick={() => {
                setScript(preview);
                setError("");
              }}
            >
              Studio plots
            </button>
            <button
              className="btn small-btn"
              disabled={running}
              onClick={() => {
                setScript(template);
                setError("");
              }}
            >
              Patch solver
            </button>
            <button className="btn small-btn" disabled={running} onClick={() => input.current?.click()}>
              <Upload />
              Open .m
            </button>
            <input
              type="file"
              hidden
              ref={input}
              accept=".m"
              aria-label="MATLAB file"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                if (!/\.m$/i.test(f.name) || !f.size || f.size > 1000000) {
                  setError("Choose a nonempty .m file up to 1 MB.");
                  return;
                }
                try {
                  setScript(await f.text());
                  setError("");
                } catch {
                  setError("This script could not be read.");
                }
              }}
            />
          </div>
        </div>
        <p className="form-note">
          {script === preview
            ? `Studio plots reproduce the ${ghz(design.frequencyGhz)} GHz analytical estimate in MATLAB. Use Patch solver for a separate Antenna Toolbox calculation.`
            : script === template
              ? `Antenna Toolbox · Single rectangular patch element at ${ghz(design.frequencyGhz)} GHz. This is not an array or cross-shaped model.`
              : "Custom script · Review every command before running it on your paired computer."}
        </p>
        <textarea
          className="code-area"
          aria-label="MATLAB script"
          disabled={running}
          rows={11}
          value={script}
          onChange={(e) => setScript(e.target.value)}
          spellCheck={false}
        />
        {error && (
          <p role="alert" className="error-message">
            {error}
          </p>
        )}
        <div className="action-row">
          <button
            className="btn accent"
            type="button"
            disabled={!device.connection || isBusy(device) || !script.trim()}
            onClick={() => (script === preview || script === template ? run() : setConfirm(true))}
          >
            {running ? <Loader2 className="spinning" /> : <Play />}
            {running ? "Running…" : "Run Script"}
          </button>
          <button
            className="btn"
            disabled={!script.trim()}
            onClick={() => downloadText("novaa_script.m", script)}
          >
            <Download />
            Save .m
          </button>
        </div>
      </section>
      {confirm && (
        <Modal title="Run custom script?" close={() => setConfirm(false)}>
          <p className="form-note">
            This runs the editor contents in MATLAB on {desktop.health?.hostname}. Only run commands you
            trust. Scripts may change files and the current session.
          </p>
          <div className="modal-actions">
            <button className="btn" onClick={() => setConfirm(false)}>
              Cancel
            </button>
            <button className="btn accent" disabled={!device.connection || isBusy(device)} onClick={run}>
              <Play />
              Run in MATLAB
            </button>
          </div>
        </Modal>
      )}
      {running && <JobNotice app="MATLAB" />}
      {output && (
        <section className="panel block-panel tool-block">
          <div className="input-row">
            <div className="panel-title">
              <Terminal size={20} className="title-icon" />
              <h2>MATLAB Output</h2>
            </div>
            <span className="tag ok">{output.durationSec}s</span>
          </div>
          <pre>{output.output || "No console output."}</pre>
          {(output.s11?.length ?? 0) > 1 && <Sweep result={output} app="MATLAB" />}
          {output.images?.map(
            (src, i) =>
              /^data:image\/png;base64,/.test(src) && (
                <div className="solver-image" key={i}>
                  <Image unoptimized width={1200} height={780} alt={`MATLAB Figure ${i + 1}`} src={src} />
                  <a className="link-btn" download={`Ram Antenna-MATLAB-${i + 1}.png`} href={src}>
                    <Download size={16} />
                    Save figure {i + 1}
                  </a>
                </div>
              ),
          )}
          {output.jobDir && <p className="form-note">Local output: {output.jobDir}</p>}
        </section>
      )}
    </div>
  );
}

function JobNotice({ app }: { app: string }) {
  return (
    <div className="panel job-notice" role="status">
      <Loader2 className="spinning" size={18} />
      Running in {app} on your computer. Leave the terminal open while the job finishes.
    </div>
  );
}

const fields = [
  ["f0Ghz", "Center frequency (GHz)"],
  ["er", "Dielectric constant"],
  ["tanDelta", "Loss tangent"],
  ["hMm", "Substrate (mm)"],
  ["patchL", "Patch length (mm)"],
  ["patchW", "Patch width (mm)"],
  ["groundW", "Ground size (mm)"],
] as const;
const reference = {
  f0Ghz: 4.8,
  er: 2.2,
  tanDelta: 0.0007,
  hMm: 1.5,
  patchW: 68,
  patchL: 68,
  groundW: 90,
  shape: "cross",
  dualPol: true,
};
type CSTProps = BaseProps & {
  source: CSTSource;
  setSource: (s: CSTSource) => void;
  plot: (text: string) => void;
};
export function CSTPanel({ desktop, open, design, result, source, setSource, plot }: CSTProps) {
  const device = desktop.devices.cst;
  const running = device.phase === "running";
  const [params, setParams] = useState(() => studioPatch(design, result));
  const prevFreq = useRef(design.frequencyGhz);
  // Follow the Studio frequency until the user edits the CST center frequency manually.
  useEffect(() => {
    if (design.frequencyGhz === prevFreq.current) return;
    const prev = prevFreq.current;
    prevFreq.current = design.frequencyGhz;
    setParams((p) => (p.f0Ghz === prev ? { ...p, f0Ghz: design.frequencyGhz } : p));
  }, [design.frequencyGhz]);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const monitor = design.frequencyGhz;
  function runProject() {
    setError("");
    if (source.file) {
      if (
        !source.file.size ||
        source.file.size > 256 * 1024 * 1024 ||
        !source.file.name.toLowerCase().endsWith(".cst")
      ) {
        setError("Choose a nonempty .cst file up to 256 MB, or use a local path.");
        return;
      }
      void desktop.run("cst", source.file, monitor);
      return;
    }
    const path = source.path.trim();
    if (!path.toLowerCase().endsWith(".cst")) {
      setError("Specify a .cst project file.");
      return;
    }
    void desktop.run("cst", {
      mode: "existing",
      f0Ghz: monitor,
      ...((path.startsWith("https://") || path.startsWith("http://")) ? { cstUrl: path } : { cstLocalPath: path }),
    });
  }
  const useStudio = () => setParams(studioPatch(design, result));
  const runDisabled = !device.connection || isBusy(device);
  return (
    <div className="report-stack">
      <ConnectionCard desktop={desktop} id="cst" open={open} />
      <section className="panel block-panel tool-block">
        <div className="panel-title">
          <FileCode2 size={19} className="title-icon" />
          <h2>Open a CST project</h2>
        </div>
        <p className="form-note">
          Run a standalone project in a new local job folder. File contents go directly to your paired
          desktop, never to the website server. Only run projects you trust.
        </p>
        {source.file ? (
          <div className="project-file">
            <FileCode2 size={19} />
            <span>{source.file.name}</span>
            <small>
              {source.file.size < 1048576
                ? `${Math.max(1, Math.ceil(source.file.size / 1024))} KB`
                : `${(source.file.size / 1048576).toFixed(2)} MB`}
            </small>
            <button
              type="button"
              className="icon-btn"
              disabled={running}
              aria-label="Remove CST file"
              onClick={() => {
                setSource({ path: "" });
                setError("");
              }}
            >
              <X />
            </button>
          </div>
        ) : (
          <div className="choose-cst">
            <button type="button" className="btn" disabled={running} onClick={() => input.current?.click()}>
              <Upload />
              Choose .cst
            </button>
            <span>or</span>
            <input
              className="text-field"
              type="text"
              value={source.path}
              onChange={(e) => {
                setSource({ path: e.target.value });
                setError("");
              }}
              disabled={running}
              aria-label="CST project path or project URL"
              placeholder="Full local path or project URL"
            />
          </div>
        )}
        <input
          type="file"
          ref={input}
          hidden
          aria-label="CST project file"
          accept=".cst"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) {
              setSource({ path: "", file: f });
              setError("");
            }
          }}
        />
        {error && (
          <p role="alert" className="error-message">
            {error}
          </p>
        )}
        <div className="connection-line">
          <button
            type="button"
            className="btn accent"
            disabled={runDisabled || (!source.path.trim() && !source.file)}
            onClick={runProject}
          >
            {running ? <Loader2 className="spinning" /> : <Play />}Run project
          </button>
          <span className="muted-label">Monitor: {ghz(monitor)} GHz · Port 1</span>
        </div>
      </section>
      {running && <JobNotice app="CST" />}
      {device.output && <CSTReport result={device.output} plot={plot} />}
      <form
        className="panel block-panel tool-block"
        onSubmit={(e) => {
          e.preventDefault();
          if (!runDisabled) void desktop.run("cst", { mode: "build", ...params, groundL: params.groundW });
        }}
      >
        <div className="connection-line">
          <div className="panel-title">
            <Box className="title-icon" size={20} />
            <h2>Patch Model</h2>
          </div>
          <div className="action-row">
            <button className="btn small-btn" type="button" onClick={() => setParams(reference)}>
              4.8 GHz reference
            </button>
            <button type="button" className="btn small-btn" onClick={useStudio}>
              Use Studio values
            </button>
          </div>
        </div>
        <p className="form-note">
          Build a single patch or cross in CST with lumped feeds. Studio values size one starting element
          using the current frequency and dielectric. Verify feed positions, solver boundaries and material
          settings in CST.
        </p>
        <div className="cst-fields">
          <SelectField
            label="Shape"
            items={[
              { id: "cross", name: "Cross-shaped" },
              { id: "patch", name: "Rectangular" },
            ]}
            value={params.shape}
            onChange={(shape) => setParams({ ...params, shape })}
          />
          {fields.map(([key, label]) => (
            <label key={key} className="form-field">
              <span>{label}</span>
              <input
                type="number"
                step="any"
                min={key === "tanDelta" ? 0 : key === "er" ? 1 : key === "f0Ghz" ? 0.1 : 0.01}
                max={key === "tanDelta" ? 0.999 : key === "f0Ghz" ? 40 : undefined}
                required
                value={Number.isNaN(params[key]) ? "" : params[key]}
                onChange={(e) => setParams({ ...params, [key]: e.target.valueAsNumber })}
              />
            </label>
          ))}
        </div>
        <label className="check-row">
          <input
            type="checkbox"
            checked={params.dualPol}
            onChange={(e) => setParams({ ...params, dualPol: e.target.checked })}
          />
          Two 50 Ω feeds
        </label>
        <button type="submit" className="btn accent" disabled={runDisabled}>
          {running ? <Loader2 className="spinning" /> : <Play />}Build &amp; Simulate
        </button>
      </form>
    </div>
  );
}
function Sweep({ result: r, app }: { result: RunResult; app: string }) {
  const data = r.s11 || [],
    fs = data.map((p) => p.freq);
  const curves = [{ name: "S1,1", plotted: true, color: "#2046b6", values: data.map((p) => p.s11) }];
  if (r.s22 && r.s22.length === data.length && r.s22.every((p, i) => p.freq === fs[i]))
    curves.push({ name: "S2,2", plotted: true, color: "#ef7921", values: r.s22.map((p) => p.s11) });
  return (
    <MatlabWindow title="S-Parameters" downloadName={`Ram Antenna-${app}.png`}>
      <SParamFigure
        d={{
          freqs: fs,
          curves,
          fStart: fs[0],
          fStop: fs.at(-1)!,
          minS11: 0,
          minS22: 0,
          resonance1: 0,
          resonance2: 0,
        }}
        label={`${app} · Desktop job ${r.jobId || ""}`}
      />
    </MatlabWindow>
  );
}
function CSTReport({ result: r, plot }: { result: RunResult; plot: (text: string) => void }) {
  const data = r.s11 || [],
    field = r.farfield || [];
  const peak = field.length ? field.reduce((a, b) => (a.db > b.db ? a : b)) : null;
  const low = data.length ? data.reduce((a, b) => (b.s11 < a.s11 ? b : a)) : null;
  const csv = ["frequency_GHz,s11_db", ...data.map((p) => `${p.freq},${p.s11}`)].join("\n");
  return (
    <>
      <section className="panel block-panel tool-block">
        <div className="input-row">
          <h2>CST Output</h2>
          <span className="tag ok">{r.durationSec}s</span>
        </div>
        {r.submittedName && <p className="form-note">{r.submittedName}</p>}
        <p className="form-note">{r.summary}</p>
        {low && (
          <div className="integration-meta">
            <span>
              Min S11<b>{low.s11.toFixed(2)} dB</b>
            </span>
            <span>
              Frequency<b>{low.freq.toFixed(4)} GHz</b>
            </span>
            <span>
              VSWR
              <b>
                {low.s11 < 0 ? ((1 + 10 ** (low.s11 / 20)) / (1 - 10 ** (low.s11 / 20))).toFixed(3) : "—"}
              </b>
            </span>
          </div>
        )}
        <div className="action-row">
          <button
            type="button"
            className="btn"
            onClick={() => plot(buildMatlabFromCST(data, field, r.frequency || 4.8))}
          >
            <ChartNoAxesCombined />
            Send to MATLAB
          </button>
          {data.length > 1 && (
            <button
              type="button"
              className="btn"
              onClick={() => downloadText("novaa_cst_s11.csv", csv, "text/csv")}
            >
              <Download />
              S11 CSV
            </button>
          )}
        </div>
        {r.jobDir && <p className="form-note">Local output: {r.jobDir}</p>}
        {!!r.log?.length && (
          <details>
            <summary>Solver log</summary>
            <pre>{r.log.join("\n")}</pre>
          </details>
        )}
      </section>
      {data.length > 1 && <Sweep result={r} app="CST" />}
      {peak && field.length > 1 && r.frequency && (
        <MatlabWindow title="Far field" downloadName="Ram Antenna-CST-field.png">
          <FarfieldFigure
            d={{
              freqGhz: r.frequency,
              points: field,
              quantity: r.quantity || "Field",
              phi: 90,
              port: r.port || "Port 1",
              mainLobeDb: peak.db,
              mainLobeDir: peak.theta,
              beamwidth: NaN,
              sideLobe: NaN,
            }}
            label={`CST Studio · Check your monitor settings at ${ghz(r.frequency)} GHz`}
          />
        </MatlabWindow>
      )}
    </>
  );
}

function studioPatch(design: Design, result: Results) {
  const { patch } = result;
  const m = materialOf(design.substrate);
  return {
    f0Ghz: design.frequencyGhz,
    er: design.dielectric,
    tanDelta: m.loss,
    hMm: design.thicknessMm,
    patchW: +patch.W.toFixed(3),
    patchL: +patch.L.toFixed(3),
    groundW: Math.ceil(1.6 * Math.max(patch.L, patch.W)),
    shape: design.antennaType === "Custom" ? "cross" : "patch",
    dualPol: design.polarization === "Dual",
  };
}

type QuickRunProps = {
  desktop: Desktop;
  design: Design;
  result: Results;
  dirty: boolean;
  openTool: (id: "matlab" | "cst", script?: string) => void;
};
export function DesktopRunMenu({ desktop, design, result, dirty, openTool }: QuickRunProps) {
  const { matlab, cst } = desktop.devices;
  const eligible = ["Patch", "Array", "Custom"].includes(design.antennaType) && result.patch.L > 0;
  const label = design.antennaType === "Custom" ? "cross patch" : "patch element";
  const canSolveInMatlab = eligible && design.antennaType !== "Custom";
  const solve = (app: "matlab" | "cst", solver: boolean) => {
    if (dirty || isBusy(desktop.devices[app])) return;
    if (app === "cst") {
      const model = studioPatch(design, result);
      openTool("cst");
      void desktop.run("cst", { ...model, mode: "build", groundL: model.groundW });
    } else {
      const script = solver
        ? buildAntennaToolboxScript(
            design.frequencyGhz,
            design.dielectric,
            design.thicknessMm,
            result.patch.L,
            result.patch.W,
            materialOf(design.substrate).loss,
          )
        : plotScript(result, "matlab");
      openTool("matlab", script);
      void desktop.run("matlab", { code: script, timeoutSec: 590 });
    }
  };
  return (
    <DropMenu label="Desktop runs" kind="native-run-trigger" trigger={<ChevronUp size={16} />}>
      <div className="drop-label">
        {dirty
          ? "Run the preview to apply edits first"
          : `On this computer · ${ghz(design.frequencyGhz)} GHz`}
      </div>
      {cst.connection && eligible && (
        <button type="button" disabled={dirty || isBusy(cst)} onClick={() => solve("cst", true)}>
          <SolverMark id="cst" size={18} />
          Solve {label} in CST
        </button>
      )}
      {matlab.connection && canSolveInMatlab && (
        <button type="button" disabled={dirty || isBusy(matlab)} onClick={() => solve("matlab", true)}>
          <SolverMark id="matlab" size={18} />
          Solve patch element in MATLAB
        </button>
      )}
      {matlab.connection && (
        <button type="button" disabled={dirty || isBusy(matlab)} onClick={() => solve("matlab", false)}>
          <ChartNoAxesCombined />
          Plot preview in MATLAB
        </button>
      )}
      <hr />
      {cst.connection && (
        <button type="button" onClick={() => openTool("cst")}>
          <FileCode2 />
          Open CST projects
        </button>
      )}
      {matlab.connection && (
        <button type="button" onClick={() => openTool("matlab")}>
          <Terminal />
          Open MATLAB editor
        </button>
      )}
    </DropMenu>
  );
}
