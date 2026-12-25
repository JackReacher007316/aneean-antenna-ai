"use client";

import { useId, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleAlert,
  Download,
  Eraser,
  Eye,
  EyeOff,
  Link2,
  Loader2,
  Monitor,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  Unplug,
} from "lucide-react";
import { DEFAULT_BRIDGE_URL, type Solver, type LinkTarget } from "@/lib/bridgeClient";
import { kitUrl } from "@/lib/studio";
import { isBusy, solvers, solverNames, statusOf, type Desktop, type Device } from "./useDesktop";
import { Modal } from "./ui";

// Small vector app marks stay crisp at toolbar size and on high DPI screens.
export function SolverMark({ id, size = 27 }: { id: Solver; size?: number }) {
  const key = useId().replaceAll(":", "");
  const fill = (n: number) => `url(#${key}-${n})`;
  return (
    <svg
      width={size}
      height={size}
      className="solver-mark"
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
    >
      {id === "cst" ? (
        <>
          <defs>
            <linearGradient id={`${key}-0`} x1="0" x2="1" y1="0" y2="1">
              <stop stopColor="#74dbff" />
              <stop offset="1" stopColor="#378fff" />
            </linearGradient>
            <linearGradient id={`${key}-1`} x1="0" x2="1" y1="0" y2="1">
              <stop stopColor="#3098ff" />
              <stop offset="1" stopColor="#2454dc" />
            </linearGradient>
            <linearGradient id={`${key}-2`} x1="0" x2="1" y1="0" y2="1">
              <stop stopColor="#2471fb" />
              <stop offset="1" stopColor="#092a82" />
            </linearGradient>
          </defs>
          <path d="M20 1.8 37 11 20 20.4 3 11Z" fill={fill(0)} />
          <path d="M3 11 20 20.4V38.3L3 29Z" fill={fill(1)} />
          <path d="M37 11 20 20.4V38.3L37 29Z" fill={fill(2)} />
          <path d="M20 6.8 27.5 11 20 15.2 12.5 11Z" fill="#e6faff" />
          <path d="M7.9 19.2 15.4 23.4V31L7.9 26.9Z" fill="#89deff" />
          <path d="M32.1 19.2 24.6 23.4V31L32.1 26.9Z" fill="#47adfd" />
        </>
      ) : (
        <>
          <defs>
            <linearGradient id={`${key}-3`} x1="1" x2="0" y1="1" y2="0">
              <stop stopColor="#004c9e" />
              <stop offset=".55" stopColor="#1294c8" />
              <stop offset="1" stopColor="#95dfeb" />
            </linearGradient>
            <linearGradient id={`${key}-4`} x1=".75" x2=".2" y1="1" y2=".2">
              <stop stopColor="#0b598f" />
              <stop offset=".46" stopColor="#065786" />
              <stop offset=".74" stopColor="#bb430d" />
              <stop offset="1" stopColor="#ff9f36" />
            </linearGradient>
            <linearGradient id={`${key}-5`} x1=".9" x2="0" y1="0" y2=".52">
              <stop stopColor="#ffe47c" />
              <stop offset=".32" stopColor="#ffb020" />
              <stop offset=".52" stopColor="#ff671b" />
              <stop offset=".74" stopColor="#db2b12" />
              <stop offset="1" stopColor="#872200" />
            </linearGradient>
          </defs>
          <path d="M1 24.4 10.4 20 16.3 15.5Q22.6 25.8 15.2 31.5L10 26Z" fill={fill(3)} />
          <path
            d="M1 24.4 8.9 19.9Q14.9 12.1 17.8 14C22.5 12.5 24.3 3 27 2.5L32.4 24.4 15.2 31.5C18.9 26.3 16.1 22.7 14 20.1L10 26Z"
            fill={fill(4)}
          />
          <path
            d="M15 31.7C19.6 22.4 16.7 15.6 20.8 12.3 24.9 8.6 24.9 2.4 27.2 2.4 31.7 2.4 32.6 19 39.3 29.3 32.4 26.8 30.7 22.8 25.8 27.9L18 37.3Z"
            fill={fill(5)}
          />
          <path d="M15 31.7 18 37.3 9.8 26 13.9 19.8Q18.2 24 15 31.7Z" fill="#84d7e0" />
        </>
      )}
    </svg>
  );
}

function StateLabel({ device }: { device: Device }) {
  return (
    <span className={`device-state phase-${device.phase}`}>
      <i />
      {statusOf(device)}
    </span>
  );
}

export interface LinkControls {
  desktop: Desktop;
  open: (target: LinkTarget) => void;
  visit: (id: Solver) => void;
  clear: () => void;
}
export function SolverStrip({ desktop, open, visit, clear }: LinkControls) {
  const { devices } = desktop;
  const paired = !!desktop.session;
  return (
    <div className="solver-strip" aria-label="Desktop solver connections" role="group">
      <div className="solver-identities">
        {solvers.map((id) => {
          const device = devices[id];
          const ready = !!device.connection;
          return (
            <button
              type="button"
              className="solver-button"
              key={id}
              onClick={() => (ready ? visit(id) : open(id))}
              title={`${ready ? "Open" : "Connect"} ${solverNames[id]}`}
              aria-label={`${ready ? "Open" : "Connect"} ${solverNames[id]}`}
            >
              <SolverMark id={id} size={26} />
              <span className="solver-title">{solverNames[id]}</span>
              <StateLabel device={device} />
            </button>
          );
        })}
      </div>
      <div className="solver-actions">
        <button
          className="cache-trigger"
          type="button"
          onClick={clear}
          aria-label="Clear caches"
          title="Clear site caches"
        >
          <Eraser size={16} />
          <span>Clear caches</span>
        </button>
        <button type="button" className="connect-trigger" onClick={() => open("both")}>
          {desktop.busy ? <Loader2 size={16} className="spinning" /> : <PlugZap size={16} />}
          {paired ? "Manage link" : "Connect solvers"}
        </button>
      </div>
    </div>
  );
}

export function LinkDialog({
  target,
  close,
  desktop,
  visit,
}: {
  target: LinkTarget;
  close: () => void;
  desktop: Desktop;
  visit: (s: Solver) => void;
}) {
  return (
    <Modal
      title={
        desktop.session
          ? "Desktop connection"
          : target === "both"
            ? "Connect solvers"
            : `Connect ${solverNames[target]}`
      }
      close={close}
    >
      <LinkContent initial={target} desktop={desktop} visit={visit} compact />
    </Modal>
  );
}

export function LinkContent({
  initial = "both",
  desktop,
  visit,
  compact = false,
}: {
  initial?: LinkTarget;
  desktop: Desktop;
  visit: (s: Solver) => void;
  compact?: boolean;
}) {
  const [selection, setSelection] = useState<LinkTarget | null>(initial);
  const [code, setCode] = useState("");
  const [reveal, setReveal] = useState(false);
  const [address, setAddress] = useState(DEFAULT_BRIDGE_URL);
  const { devices, pairError, busyPair, health, session, checkedAt, busy, checking } = desktop;
  const allReady = solvers.every((id) => devices[id].connection);
  const isRunning = solvers.some((id) => devices[id].phase === "running");
  return (
    <div className={`link-content ${compact ? "compact-link" : ""}`}>
      {session && health ? (
        <>
          <div className="paired-computer">
            <span className="computer-symbol">
              <Monitor size={20} />
            </span>
            <div>
              <b>{health.hostname}</b>
              <p>
                Bridge {health.bridgeVersion} ·{" "}
                {checkedAt
                  ? `Checked ${checkedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`
                  : "Paired"}
              </p>
            </div>
            <button
              className="icon-btn"
              type="button"
              disabled={checking || busyPair}
              onClick={() => desktop.check()}
              title="Check connection"
              aria-label="Check connection"
            >
              <RefreshCw className={checking ? "spinning" : ""} />
            </button>
          </div>
          <div className="device-rows" aria-live="polite">
            {solvers.map((id) => {
              const dev = devices[id];
              const active = !!dev.connection;
              const details = dev.connection
                ? [dev.connection.method, dev.connection.version].filter(Boolean).join(" · ")
                : dev.phase === "connecting"
                  ? "Waiting for the application…"
                  : dev.phase === "error"
                    ? "Check the application on your desktop."
                    : health[id].installed
                      ? "Installation detected"
                      : "Not detected. Try connecting to check.";
              return (
                <div key={id} className="app-check">
                  <div className="app-row">
                    <SolverMark id={id} size={33} />
                    <div className="app-info">
                      <div>
                        <b>{solverNames[id]}</b>
                        <StateLabel device={dev} />
                      </div>
                      <p>{details}</p>
                    </div>
                    <button
                      type="button"
                      className="btn small-btn"
                      onClick={() => (active ? visit(id) : desktop.connect(id))}
                      disabled={dev.phase === "connecting"}
                      aria-label={`${active ? "Open" : dev.phase === "error" ? "Retry" : "Connect"} ${solverNames[id]}`}
                    >
                      {dev.phase === "connecting" ? (
                        <Loader2 className="spinning" />
                      ) : active ? (
                        <>
                          Open <ArrowUpRight />
                        </>
                      ) : dev.phase === "error" ? (
                        "Retry"
                      ) : (
                        "Connect"
                      )}
                    </button>
                  </div>
                  {dev.phase === "error" && (
                    <p className="link-error">
                      <CircleAlert size={15} />
                      {dev.error}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <div className="paired-actions">
            <button
              type="button"
              className="reset-btn"
              onClick={() => {
                desktop.disconnect();
                setCode("");
              }}
              disabled={busy}
            >
              <Unplug size={15} />
              Disconnect
            </button>
            {!allReady && (
              <button
                className="btn accent"
                type="button"
                disabled={busy}
                onClick={() => {
                  const needed = solvers.filter((id) => !devices[id].connection);
                  desktop.connect(needed.length === 2 ? "both" : needed[0]);
                }}
              >
                {busy ? <Loader2 className="spinning" /> : <Link2 />}
                {busy
                  ? "Working…"
                  : solvers.some((id) => devices[id].connection)
                    ? "Connect remaining"
                    : "Connect both"}
              </button>
            )}
            {allReady && (
              <span className="pair-note">
                {isRunning ? (
                  <>
                    <Loader2 size={15} className="spinning" />
                    Job in progress
                  </>
                ) : (
                  <>
                    <Check size={15} />
                    Both applications ready
                  </>
                )}
              </span>
            )}
          </div>
        </>
      ) : (
        <>
          <p className="link-intro">
            Pair the local bridge to run jobs directly in your licensed desktop applications.
          </p>
          <div className="link-targets" aria-label="Choose applications" role="group">
            {solvers.map((id) => {
              const selected = selection === id || selection === "both";
              return (
                <button
                  type="button"
                  key={id}
                  disabled={busyPair}
                  aria-pressed={selected}
                  onClick={() =>
                    setSelection(
                      selection === null
                        ? id
                        : selection === "both"
                          ? id === "cst"
                            ? "matlab"
                            : "cst"
                          : selected
                            ? null
                            : "both",
                    )
                  }
                >
                  <SolverMark id={id} />
                  <b>{solverNames[id]}</b>
                  <span className="selection-box">{selected && <Check size={12} />}</span>
                </button>
              );
            })}
          </div>
          <div className="bridge-instructions">
            <div>
              <span className="step-number">1</span>
              <div>
                <a href={kitUrl} download>
                  Download desktop kit <Download size={14} />
                </a>
                <p>
                  Unzip on your PC with Python 3.10+. Run <code>START_HERE.bat</code> on Windows or{" "}
                  <code>bash START_HERE.sh</code> on Mac or Linux.
                </p>
              </div>
            </div>
            <div>
              <span className="step-number">2</span>
              <div>
                <b>Enter the code from your terminal</b>
                <p>Leave the terminal open and allow local network access if prompted.</p>
              </div>
            </div>
          </div>
          <form
            className="pair-form"
            onSubmit={(e) => {
              e.preventDefault();
              void desktop.pair(address, code, selection);
            }}
          >
            <label className="pair-code">
              <input
                className="text-field"
                type={reveal ? "text" : "password"}
                disabled={busyPair}
                aria-label="Pairing code"
                autoComplete="off"
                placeholder="Pairing code"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoCapitalize="none"
                spellCheck={false}
              />
              <button
                className="icon-btn"
                type="button"
                onClick={() => setReveal(!reveal)}
                aria-label={reveal ? "Hide code" : "Show code"}
              >
                {reveal ? <EyeOff /> : <Eye />}
              </button>
            </label>
            <details className="pair-settings">
              <summary>
                Connection settings <ChevronDown size={14} />
              </summary>
              <label className="form-field">
                <span>Local bridge address</span>
                <input
                  type="url"
                  disabled={busyPair}
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
              </label>
              <p>
                Default: 127.0.0.1:8765 · Python 3.10 or newer. If you’re in an embedded preview, open Novaa Antenna
                in a new tab.
              </p>
            </details>
            {pairError && (
              <div className="link-error" role="alert">
                <CircleAlert size={16} />
                <div>
                  {pairError}
                  {pairError.includes("embedded") && (
                    <a className="link-btn" href="/?tab=integrations" target="_blank" rel="noreferrer">
                      Open in a new tab
                      <ArrowUpRight size={14} />
                    </a>
                  )}
                </div>
              </div>
            )}
            <button type="submit" className="btn accent pair-submit" disabled={busyPair || !code.trim()}>
              {busyPair ? <Loader2 className="spinning" /> : <PlugZap />}
              {busyPair ? "Checking bridge…" : selection ? "Pair & connect" : "Pair bridge only"}
            </button>
            <span className="pair-security">
              <ShieldCheck size={15} />
              Your pairing code stays in this tab. Only run trusted files.
            </span>
          </form>
        </>
      )}
    </div>
  );
}

export function ConnectionCard({
  desktop,
  id,
  open,
}: {
  desktop: Desktop;
  id: Solver;
  open: (target: LinkTarget) => void;
}) {
  const device = desktop.devices[id],
    name = solverNames[id];
  const active = !!device.connection;
  return (
    <section className="panel block-panel tool-block native-connection">
      <div className="connection-line">
        <div className="app-row">
          <SolverMark id={id} size={38} />
          <div className="app-info">
            <div>
              <h2>{name}</h2>
              <StateLabel device={device} />
            </div>
            <p>
              {active
                ? `${device.connection?.method} · ${device.connection?.version || desktop.health?.hostname}`
                : desktop.session
                  ? `Paired with ${desktop.health?.hostname}. Connect ${name} to continue.`
                  : "Use your licensed desktop installation."}
            </p>
          </div>
        </div>
        {active ? (
          <button type="button" className="btn small-btn" onClick={() => open(id)}>
            Manage link
            <ArrowRight />
          </button>
        ) : (
          <button
            type="button"
            className="btn accent"
            onClick={() => (desktop.session ? desktop.connect(id) : open(id))}
            disabled={isBusy(device)}
          >
            {device.phase === "connecting" ? <Loader2 className="spinning" /> : <PlugZap />}
            {device.phase === "connecting" ? "Connecting…" : `Connect ${name}`}
          </button>
        )}
      </div>
      {(device.error || desktop.pairError) && (
        <p className="link-error" role="alert">
          <CircleAlert size={16} />
          {device.error || desktop.pairError}
        </p>
      )}
    </section>
  );
}
