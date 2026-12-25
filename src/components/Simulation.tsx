"use client";

import { useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  CircleCheck,
  Gauge,
  Lightbulb,
  Play,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Grid2X2,
} from "lucide-react";
import {
  ANTENNAS,
  db,
  FEEDS,
  ghz,
  MATERIALS,
  materialOf,
  POLARIZATIONS,
  type Design,
  type Results,
} from "@/lib/studio";
import { Modal, PanelHeading, SelectField } from "./ui";
import { FieldViewer } from "./FieldViewer";
import { ResponseChart } from "./ResponseChart";

export interface SimulationProps {
  current: Design;
  result: Results;
  draft: Design;
  change: (next: Design) => void;
  run: () => void;
  reset: () => void;
  busy: boolean;
  dirty: boolean;
  nativeActions?: ReactNode;
  ask: (prompt?: string) => void;
}

export function ParameterPanel({
  draft,
  change,
  run,
  reset,
  busy,
  dirty,
  nativeActions,
  designer = false,
}: Pick<SimulationProps, "draft" | "change" | "run" | "reset" | "busy" | "dirty" | "nativeActions"> & {
  designer?: boolean;
}) {
  const [advanced, setAdvanced] = useState(false);
  const [gain, setGain] = useState("");
  const [thickness, setThickness] = useState("");
  const set = (partial: Partial<Design>) => change({ ...draft, ...partial });
  const max = draft.frequencyGhz > 10 ? 40 : 10;
  const freq = draft.frequencyGhz;
  return (
    <section className="panel param-panel">
      <PanelHeading title={designer ? "Design Settings" : "Parameters"} icon={SlidersHorizontal}>
        <button type="button" className="reset-btn" disabled={busy} onClick={reset}>
          <RotateCcw size={14} />
          Reset
        </button>
      </PanelHeading>
      <form
        className="parameter-form"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <SelectField
          label="Antenna type"
          value={draft.antennaType}
          icon={Grid2X2}
          items={ANTENNAS}
          onChange={(v) => set({ antennaType: v })}
        />
        <div className="frequency-control">
          <div className="input-row">
            <label className="control-label" htmlFor="operating-frequency">
              Frequency
            </label>
            <label className="frequency-value">
              <input
                id="operating-frequency"
                type="number"
                min={0.1}
                max={40}
                step="any"
                required
                value={freq || ""}
                placeholder="0.1"
                onChange={(e) => set({ frequencyGhz: Number(e.target.value) })}
              />
              <span>GHz</span>
            </label>
          </div>
          <input
            type="range"
            min="0.1"
            max={max}
            step="0.01"
            aria-label="Frequency slider"
            value={freq}
            onChange={(e) => set({ frequencyGhz: Number(e.target.value) })}
            style={{ "--fill": `${Math.max(0, ((freq - 0.1) / (max - 0.1)) * 100)}%` } as React.CSSProperties}
          />
          <div className="freq-scale">
            <span>0.1 GHz</span>
            <span>{max} GHz</span>
          </div>
        </div>
        <SelectField
          label="Substrate"
          value={draft.substrate}
          items={MATERIALS.map((m) => ({
            id: m.name,
            name: `${m.name === "FR4" ? "FR-4" : m.name} (εr = ${m.er})`,
          }))}
          onChange={(name) => {
            const m = materialOf(name);
            set({ substrate: name, dielectric: m.er, thicknessMm: m.h });
          }}
        />
        <div className="input-pair">
          <SelectField
            label="Feed type"
            value={draft.feedType}
            items={FEEDS.includes(draft.feedType) ? FEEDS : [draft.feedType, ...FEEDS]}
            onChange={(v) => set({ feedType: v })}
          />
          <SelectField
            label="Polarization"
            value={draft.polarization}
            items={POLARIZATIONS}
            onChange={(v) => set({ polarization: v })}
          />
        </div>
        <button
          type="button"
          className="advanced-btn"
          onClick={() => {
            setGain(String(draft.targetGain));
            setThickness(String(draft.thicknessMm));
            setAdvanced(true);
          }}
        >
          Advanced settings
          <ChevronRight size={15} />
        </button>
        <div className={nativeActions ? "native-run-group" : "normal-run-group"}>
          <button
            type="submit"
            disabled={busy}
            className="btn accent run-btn"
            title={
              dirty
                ? "Apply pending changes"
                : nativeActions
                  ? "Run an analytical preview. Use the arrow for desktop jobs."
                  : undefined
            }
          >
            {busy ? <Loader2 className="spinning" size={17} /> : <Play fill="currentColor" size={16} />}{" "}
            {busy
              ? "Simulating…"
              : nativeActions
                ? "Run Studio preview"
                : designer
                  ? "Simulate Design"
                  : "Run Simulation"}
            {dirty && !busy && <span className="unsaved-dot" aria-hidden="true" />}
          </button>
          {nativeActions}
        </div>
      </form>
      {advanced && (
        <Modal title="Advanced settings" close={() => setAdvanced(false)}>
          <form
            className="modal-form"
            onSubmit={(e) => {
              e.preventDefault();
              set({ thicknessMm: Number(thickness), targetGain: Number(gain) });
              setAdvanced(false);
            }}
          >
            <label>
              <span>Substrate thickness (mm)</span>
              <input
                type="number"
                required
                step="any"
                min={0.05}
                max={10}
                value={thickness}
                onChange={(e) => setThickness(e.target.value)}
              />
            </label>
            <label>
              <span>Target gain (dBi)</span>
              <input
                type="number"
                required
                step="any"
                min={-10}
                max={60}
                value={gain}
                onChange={(e) => setGain(e.target.value)}
              />
            </label>
            <p className="form-note">
              Target gain is a design goal. The estimated gain is calculated independently.
            </p>
            <div className="modal-actions">
              <button className="btn" type="button" onClick={() => setAdvanced(false)}>
                Cancel
              </button>
              <button className="btn accent">Apply settings</button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}

export function Insights({ current, result, ask }: Pick<SimulationProps, "current" | "result" | "ask">) {
  const reflection = Math.pow(10, result.s11 / 10) * 100;
  const matched = result.s11 <= -15,
    meetsGain = result.gain >= current.targetGain;
  const bandwidth = result.bandwidthGhz,
    low = ghz(result.resonantFreq - bandwidth / 2),
    high = ghz(result.resonantFreq + bandwidth / 2);
  return (
    <section className="panel insights-panel">
      <PanelHeading title="AI Insights" icon={Sparkles}>
        <button type="button" className="link-btn" onClick={() => ask()}>
          Ask AI <ArrowUpRight size={15} />
        </button>
      </PanelHeading>
      <div className="insights-content">
        <div className="insight">
          <CircleCheck className={matched ? "positive" : "attention"} />
          <div>
            <h3>{matched ? "Excellent impedance match" : "Check impedance matching"}</h3>
            <p>
              S11 of <b>{db(result.s11, 1)} dB</b> at {ghz(current.frequencyGhz)} GHz indicates{" "}
              {reflection < 1 ? "less than 1%" : `${reflection.toFixed(1)}%`} reflected power.
            </p>
          </div>
        </div>
        <div className="insight">
          <Lightbulb className="attention" />
          <div>
            <h3>
              {bandwidth / current.frequencyGhz < 0.055 ? "Bandwidth optimization" : "Check band coverage"}
            </h3>
            <p>
              {bandwidth / current.frequencyGhz < 0.055
                ? `The −10 dB band spans ${(bandwidth * 1000).toFixed(0)} MHz. Try a thicker substrate and recheck the match.`
                : `The estimated −10 dB range is ${low}–${high} GHz. Check your operating band against both edges.`}
            </p>
          </div>
        </div>
        <div className="insight">
          <Gauge className={meetsGain ? "positive" : "attention"} />
          <div>
            <h3>{meetsGain ? "Gain target met" : "Gain below target"}</h3>
            <p>
              Peak gain is {Math.abs(result.gain - current.targetGain).toFixed(2)} dB{" "}
              {meetsGain ? "above" : "below"} the {current.targetGain} dBi target.{" "}
              {meetsGain ? "Verify with a full-wave solver." : "Consider a higher-directivity topology."}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Simulation(props: SimulationProps) {
  return (
    <div className="studio-grid">
      <FieldViewer result={props.result} />
      <ParameterPanel {...props} />
      <ResponseChart data={props.result.s11Curve} id="studio-curve" />
      <Insights {...props} />
    </div>
  );
}
