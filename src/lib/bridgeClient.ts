// Client-side helpers to talk directly to the Novaa Antenna Local Bridge on the user's PC.
import type { TouchstoneResult } from "./touchstone";

export const DEFAULT_BRIDGE_URL = "http://127.0.0.1:8765";

export type Solver = "matlab" | "cst";
export type LinkTarget = Solver | "both";
export type Pair = { address: string; code: string };
export interface DeviceInfo {
  installed: boolean;
  connected?: boolean;
  version?: string | null;
  method?: string;
  batch?: boolean;
  busy?: boolean;
  error?: string;
}
export interface BridgeHealth {
  ok: boolean;
  realBridge: boolean;
  bridgeVersion: string;
  hostname: string;
  matlab: DeviceInfo;
  cst: DeviceInfo;
}
export interface Connection {
  ok: boolean;
  real: boolean;
  version?: string;
  method?: string;
  batch?: boolean;
  note?: string;
}
export interface RunResult {
  ok: boolean;
  real: boolean;
  submittedScript?: string;
  submittedName?: string;
  images?: string[];
  jobDir?: string;
  output?: string;
  durationSec?: number;
  summary?: string;
  log?: string[];
  s11?: { freq: number; s11: number }[];
  s22?: { freq: number; s11: number }[];
  farfield?: { theta: number; db: number }[];
  frequency?: number;
  port?: string;
  quantity?: string;
  jobId?: string;
}

export class BridgeFailure extends Error {
  constructor(
    message: string,
    readonly failure: "offline" | "unpaired" | "timeout" | "request" | "application" = "application",
  ) {
    super(message);
  }
}

export function localBridgeAddress(value: string) {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new BridgeFailure("Enter a valid local address, like http://127.0.0.1:8765.", "request");
  }
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost"].includes(url.hostname) ||
    !url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  ) {
    throw new BridgeFailure(
      "Use a loopback HTTP address and port, such as http://127.0.0.1:8765.",
      "request",
    );
  }
  return url.origin;
}

const allowedCommands = new Set([
  "/health",
  "/status",
  "/disconnect",
  "/cst/project",
  "/matlab/connect",
  "/cst/connect",
  "/matlab/run",
  "/cst/run",
]);

// Desktop traffic goes straight from the browser to the loopback agent. The
// temporary code exists only in memory and the request header, never in a URL.
export async function bridgeRequest<T>(
  address: string,
  code: string,
  command: string,
  payload?: unknown,
  timeoutMs = 9000,
  signal?: AbortSignal,
  monitorGhz?: number,
): Promise<T> {
  const origin = localBridgeAddress(address);
  if (!allowedCommands.has(command)) throw new BridgeFailure("Unknown desktop operation.", "request");
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(code.trim()))
    throw new BridgeFailure("Enter the pairing code printed by the desktop kit.", "unpaired");
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(stop, timeoutMs);
  if (signal?.aborted) stop();
  signal?.addEventListener("abort", stop, { once: true });
  const binary = command === "/cst/project" && payload instanceof Blob;
  try {
    const response = await fetch(origin + command, {
      method: payload === undefined ? "GET" : "POST",
      headers: {
        "X-Novaa-Pair": code.trim(),
        ...(binary && monitorGhz ? { "X-Novaa-Frequency": String(monitorGhz) } : {}),
        "Content-Type": binary ? "application/octet-stream" : "application/json",
      },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
      body: binary ? payload : payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (response.status === 401 || response.status === 403)
      throw new BridgeFailure(
        "Pairing failed. Copy the current code from the desktop terminal and try again.",
        "unpaired",
      );
    const data = await response.json().catch(() => null);
    if (!data || typeof data !== "object")
      throw new BridgeFailure("This address did not return an Novaa Antenna bridge response.", "offline");
    if (!response.ok || data.ok === false || data.error) {
      const message = data.error || data.output || "The desktop application did not complete this operation.";
      throw new BridgeFailure(
        String(message).slice(0, 1500),
        response.status === 409 ? "request" : "application",
      );
    }
    return data;
  } catch (e) {
    if (e instanceof BridgeFailure) throw e;
    if (controller.signal.aborted)
      throw new BridgeFailure(
        "The request timed out. Check the application before retrying; a desktop job may still be running.",
        "timeout",
      );
    throw new BridgeFailure(
      "Bridge unreachable. Run the desktop kit on this computer and allow local network access. If the site is embedded, open it in a new tab.",
      "offline",
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

function toVec(arr: number[]) {
  return "[" + arr.map((v) => Number(v.toFixed(4))).join(", ") + "]";
}

/** Real MATLAB script that plots Touchstone S-parameter data in genuine MATLAB figures */
export function buildMatlabFromTouchstone(ts: TouchstoneResult, title: string): string {
  title = title.replace(/[^a-zA-Z0-9_ .-]/g, "_").slice(0, 100);
  const lines: string[] = [
    `% Novaa Antenna — Real MATLAB plot of Touchstone data: ${title}`,
    `f_GHz = ${toVec(ts.freqsGhz)};`,
    `S11 = ${toVec(ts.s11Db)};`,
  ];
  if (ts.s21Db) lines.push(`S21 = ${toVec(ts.s21Db)};`);
  lines.push(
    "figure('Name', 'S-Parameters', 'Color', 'w', 'Position', [100 100 960 540]);",
    "plot(f_GHz, S11, 'Color', [0 0 0.8], 'LineWidth', 2); hold on; grid on;",
  );
  if (ts.s21Db) lines.push("plot(f_GHz, S21, 'Color', [0.85 0.45 0], 'LineWidth', 2);");
  lines.push(
    `ylim([-40 0]); xlim([${ts.freqsGhz[0].toFixed(3)} ${ts.freqsGhz[ts.freqsGhz.length - 1].toFixed(3)}]);`,
    "xlabel('Frequency / GHz'); ylabel('dB');",
    "title('S-Parameters [Magnitude in dB]');",
    `legend('S1,1'${ts.s21Db ? ", 'S2,1'" : ""}, 'Location', 'northeast');`,
    `fprintf('Real Touchstone data (%s) plotted in MATLAB.\\n', '${title.replace(/'/g, "")}');`,
    `fprintf('Min S11 = %.2f dB at %.4f GHz, BW(-10dB) = %.4f GHz, min VSWR = %.3f\\n', min(S11), f_GHz(find(S11==min(S11),1)), ${ts.bw10DbGhz}, ${ts.minVsWR});`,
  );
  return lines.join("\n");
}

/** Real MATLAB script that plots CST solver results (S11 + Farfield polar) inside MATLAB */
export function buildMatlabFromCST(
  s11: { freq: number; s11: number }[],
  farfield: { theta: number; db: number }[],
  f0Ghz: number,
): string {
  const lines: string[] = [];
  if (s11.length >= 2) {
    lines.push(
      `freq = ${toVec(s11.map((p) => p.freq))};`,
      `s11 = ${toVec(s11.map((p) => p.s11))};`,
      "figure('Name', 'S-Parameters', 'Color', 'w', 'Position', [100 100 960 540]);",
      "plot(freq, s11, 'Color', [0 0 0.8], 'LineWidth', 2); grid on; hold on;",
      "yline(-10, '--r', '-10 dB Spec');",
      "xlabel('Frequency / GHz'); ylabel('dB'); title('S-Parameters [Magnitude in dB] — from CST Studio');",
      `fprintf('CST result plotted in MATLAB: min S11 = %.2f dB at %.4f GHz\\n', min(s11), freq(find(s11==min(s11),1)));`,
    );
  }
  if (farfield.length >= 2) {
    lines.push(
      `theta = ${toVec(farfield.map((p) => p.theta))};`,
      `fdb = ${toVec(farfield.map((p) => p.db))};`,
      "figure('Name', 'Farfield', 'Color', 'w', 'Position', [150 150 760 680]);",
      "polarplot(deg2rad(theta), fdb, 'Color', [0.88 0.02 0], 'LineWidth', 2);",
      `title(sprintf('CST farfield cut (f = ${f0Ghz.toFixed(2)} GHz)'));`,
      "rlim([-20 max(1, max(fdb)+1)]);",
    );
  }
  if (lines.length === 0) lines.push("disp('No CST curve arrays were provided.');");
  return lines.join("\n");
}

/** Single-element MoM check. Do not silently substitute fitted curves for a missing toolbox. */
export function buildAntennaToolboxScript(
  freqGhz: number,
  er: number,
  hMm: number,
  patchL: number,
  patchW: number,
  tanDelta = 0.0007,
): string {
  const f0 = freqGhz * 1e9;
  return `% Novaa Antenna | Rectangular patch element | MATLAB Antenna Toolbox
% One probe-driven element (not an array, slots or a dual-feed model).
if isempty(which('patchMicrostrip'))
    error('Install and license MATLAB Antenna Toolbox to solve this patch.');
end
f0 = ${f0.toExponential(9)};  % Hz
L = ${(patchL / 1000).toFixed(10)}; W = ${(patchW / 1000).toFixed(10)};
h = ${(hMm / 1000).toFixed(10)};
assert(L>0 && W>0 && h>0, 'Choose positive patch and dielectric dimensions');
substrate = dielectric('FR4');
substrate.EpsilonR = ${er}; substrate.LossTangent = ${tanDelta}; substrate.Thickness = h;
ant = patchMicrostrip('Length',L,'Width',W,'GroundPlaneLength',1.6*L, ...
  'GroundPlaneWidth',1.6*W,'Height',h,'Substrate',substrate,'FeedOffset',[0.2*L 0]);
f = linspace(f0*0.80, f0*1.20, 61);
sp = sparameters(ant,f);
reflection = squeeze(sp.Parameters(1,1,:));
S11 = 20*log10(max(abs(reflection),eps));
novaa_patch_samples = [f(:)/1e9 S11(:)];
[best,k] = min(S11);
fprintf('Patch element: minimum S11 = %.2f dB at %.5f GHz\\n',best,f(k)/1e9);
figure('Color','w','Name','Patch S-parameters');plot(f/1e9,S11,'LineWidth',2);
yline(-10,'--'); grid on; xlabel('Frequency / GHz');ylabel('S11 (dB)');title('Input reflection');
% At theta = 0 the antenna points along +Z; complete the cut using azimuth -90.
elevation = -90:2:90;
front = pattern(ant,f0,90,elevation,'Type','gain');
back = pattern(ant,f0,-90,elevation,'Type','gain');
back = back(:); cut = [flipud(front(:)); back(2:end)];
figure('Color','w','Name','Patch gain');
polarplot(deg2rad(0:2:360),cut,'LineWidth',1.8);
ax = gca; ax.ThetaZeroLocation='top'; ax.ThetaDir='clockwise';
title(sprintf('Patch element gain (phi=90 deg, f=%.3f GHz)',f0/1e9));
`;
}
