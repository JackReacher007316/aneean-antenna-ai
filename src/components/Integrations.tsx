"use client";

import {
  BrainCircuit,
  CodeXml,
  Download,
  Eraser,
  Laptop,
  ArrowUpRight,
  PlugZap,
  type LucideIcon,
} from "lucide-react";
import { kitUrl, type Design, type Results, type Tab } from "@/lib/studio";
import type { Tool } from "@/app/page";
import type { LinkTarget } from "@/lib/bridgeClient";
import { PageHeading } from "./ui";
import { LinkContent, SolverMark } from "./SolverLink";
import type { Desktop } from "./useDesktop";
import { CSTPanel, MatlabPanel, type CSTSource } from "./SolverPanels";

interface Props {
  tool: Tool;
  onTool: (t: Tool) => void;
  onExtras: (t: Tab) => void;
  design: Design;
  seedScript?: string;
  onScript: (s: string) => void;
  designResult: Results;
  desktop: Desktop;
  open: (s: LinkTarget) => void;
  clear: () => void;
  source: CSTSource;
  setSource: (s: CSTSource) => void;
}
const tools: [Tool | "models" | "anaconda", string, LucideIcon | null][] = [
  ["bridge", "Direct link", PlugZap],
  ["cst", "CST Studio", null],
  ["matlab", "MATLAB", null],
  ["anaconda", "Python & Anaconda", CodeXml],
  ["models", "AI Models", BrainCircuit],
];

export function Integrations({
  tool,
  onTool,
  onExtras,
  design,
  seedScript,
  onScript,
  designResult,
  desktop,
  open,
  clear,
  source,
  setSource,
}: Props) {
  const loadMatlab = (text: string) => {
    onScript(text);
    onTool("matlab");
  };
  const { devices, session } = desktop;
  const statuses: Record<Tool, boolean> = {
    bridge: !!session,
    cst: !!devices.cst.connection,
    matlab: !!devices.matlab.connection,
  };
  return (
    <>
      <PageHeading
        title="Integrations"
        description="Use your local solvers on your PC or configure an AI provider."
      >
        <button className="btn" onClick={clear}>
          <Eraser />
          Clear caches
        </button>
        <a href={kitUrl} className="btn accent" download>
          <Download />
          Download Desktop Kit
        </a>
      </PageHeading>
      <div className="tool-layout direct-layout">
        <aside className="tool-rail">
          <div className="panel tool-links">
            {tools.map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                aria-pressed={id === tool}
                onClick={() => (id === "models" || id === "anaconda" ? onExtras(id) : onTool(id))}
              >
                {Icon ? <Icon size={18} /> : <SolverMark id={id === "cst" ? "cst" : "matlab"} size={21} />}
                {label}
                {id === "models" || id === "anaconda" ? (
                  <ArrowUpRight className="tool-trailing" size={14} />
                ) : statuses[id] ? (
                  <span className="connected-dot" />
                ) : null}
              </button>
            ))}
          </div>
          <div className="panel rail-caption">
            <Laptop size={21} className="title-icon" />
            <h3>On this computer</h3>
            <p>Solver jobs go to the paired desktop directly. No account or AI key is required.</p>
            {session ? (
              <button type="button" onClick={() => open("both")} className="link-btn">
                Manage link <ArrowUpRight size={15} />
              </button>
            ) : (
              <a className="link-btn" href="bridge/novaa_bridge.py" download="novaa_bridge.py">
                <Download size={14} />
                Bridge script only
              </a>
            )}
          </div>
        </aside>
        <div className="tool-content">
          {tool === "bridge" && (
            <div className="report-stack">
              <section className="panel block-panel desktop-page">
                <div className="input-row">
                  <div className="panel-title">
                    <PlugZap size={21} className="title-icon" />
                    <h2>Direct solver link</h2>
                  </div>
                  <span className="tag">Option A</span>
                </div>
                <LinkContent desktop={desktop} visit={onTool} />
              </section>
              <section className="panel block-panel desktop-help">
                <h2>Connection guide</h2>
                <details>
                  <summary>How do I connect an open MATLAB session?</summary>
                  <p>
                    Install MATLAB Engine for Python for your MATLAB release. In the intended MATLAB session,
                    run <code>matlab.engine.shareEngine</code> before connecting. If no shared session is
                    available, the link can start an engine, use Windows COM or check the MATLAB batch
                    interface. Batch ready means a version check succeeded, not that the application stays
                    open.
                  </p>
                </details>
                <details>
                  <summary>What does CST Studio need?</summary>
                  <p>
                    Use a licensed CST installation and its supported Python version. Install the CST Python
                    library from your installation or use <code>pywin32</code> for Windows COM. Use GHz as
                    your project unit. Check ports and monitors before running your project.
                  </p>
                </details>
                <details>
                  <summary>Bridge unreachable?</summary>
                  <p>
                    Use a current desktop kit on the same computer as this browser. Allow local network
                    access, then enter the code printed by the running terminal. If the browser blocks the
                    embedded preview, open this website in a new tab. The pairing code changes on restart or
                    disconnect.
                  </p>
                </details>
                <details>
                  <summary>What does Clear caches remove?</summary>
                  <p>
                    It refreshes the website, asks the browser to clear this site’s HTTP cache, and removes
                    local cache entries and temporary solver previews. It never deletes files on your desktop
                    or clears MATLAB and CST application caches.
                  </p>
                </details>
              </section>
            </div>
          )}
          <div hidden={tool !== "matlab"}>
            <MatlabPanel
              desktop={desktop}
              open={open}
              sourceCode={seedScript}
              setScript={onScript}
              design={design}
              result={designResult}
              workDir={undefined}
            />
          </div>
          <div hidden={tool !== "cst"}>
            <CSTPanel
              desktop={desktop}
              open={open}
              source={source}
              setSource={setSource}
              design={design}
              result={designResult}
              plot={loadMatlab}
            />
          </div>
        </div>
      </div>
    </>
  );
}
