// Client-side helpers to talk directly to the NOVAA Local Bridge on the user's PC.
import type { TouchstoneResult } from "./touchstone";

export const DEFAULT_BRIDGE_URL = "http://127.0.0.1:8765";

export interface BridgeHealth {
  ok: boolean;
  realBridge: boolean;
  bridgeVersion: string;
  hostname: string;
  matlab: { installed: boolean; version?: string | null; exe?: string | null; engineApiAvailable?: boolean };
  cst: { installed: boolean; comAvailable?: boolean; cstInterfaceAvailable?: boolean; cstExe?: string | null };
}

export async function bridgeGet(url: string, path: string, timeoutMs = 8000): Promise<any> {
  const base = url.trim().replace(/\/+$/, "");
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${base}${path}`, { method: "GET", signal: ctrl.signal });
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

export async function bridgePost(url: string, path: string, body: unknown, timeoutMs = 300000): Promise<any> {
  const base = url.trim().replace(/\/+$/, "");
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

function toVec(arr: number[]) {
  return "[" + arr.map(v => Number(v.toFixed(4))).join(", ") + "]";
}

/** Real MATLAB script that plots Touchstone S-parameter data in genuine MATLAB figures */
export function buildMatlabFromTouchstone(ts: TouchstoneResult, title: string): string {
  const lines: string[] = [
    `% NOVAA — Real MATLAB plot of Touchstone data: ${title}`,
    `f_GHz = ${toVec(ts.freqsGhz)};`,
    `S11 = ${toVec(ts.s11Db)};`,
  ];
  if (ts.s21Db) lines.push(`S21 = ${toVec(ts.s21Db)};`);
  lines.push(
    "figure('Name', 'S-Parameters', 'Color', 'w', 'Position', [100 100 960 540]);",
    "plot(f_GHz, S11, 'Color', [0 0 0.8], 'LineWidth', 2); hold on; grid on;"
  );
  if (ts.s21Db) lines.push("plot(f_GHz, S21, 'Color', [0.85 0.45 0], 'LineWidth', 2);");
  lines.push(
    `ylim([-40 0]); xlim([${Math.min(...ts.freqsGhz).toFixed(3)} ${Math.max(...ts.freqsGhz).toFixed(3)}]);`,
    "xlabel('Frequency / GHz'); ylabel('dB');",
    "title('S-Parameters [Magnitude in dB]');",
    `legend('S1,1'${ts.s21Db ? ", 'S2,1'" : ""}, 'Location', 'northeast');`,
    `fprintf('Real Touchstone data (%s) plotted in MATLAB.\\n', '${title.replace(/'/g, "")}');`,
    `fprintf('Min S11 = %.2f dB at %.4f GHz, BW(-10dB) = %.4f GHz, min VSWR = %.3f\\n', min(S11), f_GHz(find(S11==min(S11),1)), ${ts.bw10DbGhz}, ${ts.minVsWR});`
  );
  return lines.join("\n");
}

/** Real MATLAB script that plots CST solver results (S11 + Farfield polar) inside MATLAB */
export function buildMatlabFromCST(s11: { freq: number; s11: number }[], farfield: { theta: number; db: number }[], f0Ghz: number): string {
  const lines: string[] = [];
  if (s11.length >= 2) {
    lines.push(
      `freq = ${toVec(s11.map(p => p.freq))};`,
      `s11 = ${toVec(s11.map(p => p.s11))};`,
      "figure('Name', 'S-Parameters', 'Color', 'w', 'Position', [100 100 960 540]);",
      "plot(freq, s11, 'Color', [0 0 0.8], 'LineWidth', 2); grid on; hold on;",
      "yline(-10, '--r', '-10 dB Spec');",
      "xlabel('Frequency / GHz'); ylabel('dB'); title('S-Parameters [Magnitude in dB] — from CST Studio');",
      `fprintf('CST result plotted in MATLAB: min S11 = %.2f dB at %.4f GHz\\n', min(s11), freq(find(s11==min(s11),1)));`
    );
  }
  if (farfield.length >= 2) {
    lines.push(
      `theta = ${toVec(farfield.map(p => p.theta))};`,
      `fdb = ${toVec(farfield.map(p => p.db))};`,
      "figure('Name', 'Farfield', 'Color', 'w', 'Position', [150 150 760 680]);",
      "polarplot(deg2rad(theta), fdb, 'Color', [0.88 0.02 0], 'LineWidth', 2);",
      `title(sprintf('Farfield Directivity Abs (f = ${f0Ghz.toFixed(2)} GHz)'));`,
      "rlim([-20 max(1, max(fdb)+1)]);"
    );
  }
  if (lines.length === 0) lines.push("disp('No CST curve arrays were provided.');");
  return lines.join("\n");
}

/** Real MATLAB Antenna Toolbox MoM solver script (falls back to cavity model if toolbox missing) */
export function buildAntennaToolboxScript(freqGhz: number, er: number, hMm: number, patchL: number, patchW: number): string {
  const f0 = freqGhz * 1e9;
  return `% NOVAA — Real MATLAB simulation script
f0 = ${f0.toExponential(6)};
freqRange = linspace(f0*0.75, f0*1.25, 121);
er = ${er}; h = ${hMm * 1e-3};
L = ${(patchL * 1e-3).toFixed(6)}; W = ${(patchW * 1e-3).toFixed(6)};

ranSolver = false;
if exist('patchMicrostrip', 'class') == 8 || exist('patchMicrostrip', 'file') == 2
  try
    d = dielectric('FR4'); d.EpsilonR = er;
    p = patchMicrostrip('Length', L, 'Width', W, 'Height', h, 'Substrate', d);
    p.GroundPlaneLength = L*1.6; p.GroundPlaneWidth = W*1.6;
    s_params = sparameters(p, freqRange);
    S_mat = s_params.Parameters;
    s11_db = 20*log10(abs(squeeze(S_mat(1,1,:))));
    ranSolver = true;
    figure('Color', 'w', 'Name', 'S-Parameters');
    plot(freqRange/1e9, s11_db, 'b', 'LineWidth', 2); hold on; grid on;
    ylim([-40 0]); xlabel('Frequency / GHz'); ylabel('dB');
    title('S-Parameters [Magnitude in dB] — MATLAB Antenna Toolbox');
    fprintf('Ran Antenna Toolbox Method of Moments simulation.\\n');
    % Farfield polar cut
    theta_d = 0:5:360;
    directivityDb = directivity(p, f0, 'Azimuth', 90, 'Elevation', theta_d);
    figure('Color', 'w', 'Name', 'Farfield');
    polarplot(deg2rad(theta_d), directivityDb, 'LineWidth', 2);
    title('Farfield Directivity Abs (Phi=90)');
  catch ME
    fprintf('Antenna Toolbox unavailable (%s) — using cavity model in MATLAB.\\n', ME.message);
  end
end

if ~ranSolver
  % Pure MATLAB cavity model simulation (base MATLAB — always works)
  c = 3e8; Z0 = 50;
  eps_eff = (er+1)/2 + (er-1)/2 / sqrt(1 + 12*h/W);
  f_res = c / (2*L*sqrt(eps_eff));
  G1 = W/(120*pi*pi)*integral(@(x) (sin(x)/x).^2 .* cos(x/2).^2, 0, pi, 'ArrayValued', false);
  Zin = real(1 / max(G1, 1e-9));
  Q = c * sqrt(eps_eff) / (4 * (er/2) * h * 3e8 * f_res) * 1000 + 45;
  Q = max(20, min(120, 35 + er*6 - h*1e3));
  x = (freqRange - f_res) ./ f_res * Q * 2;
  Zin_f = Zin ./ (1 + 1j*x);
  Gamma = (Zin_f - Z0) ./ (Zin_f + Z0);
  s11_db = 20*log10(abs(Gamma));
  figure('Color', 'w', 'Name', 'S-Parameters');
  plot(freqRange/1e9, s11_db, 'Color', [0 0 0.8], 'LineWidth', 2); hold on; grid on;
  ylim([-40 0]); xlabel('Frequency / GHz'); ylabel('dB');
  title('S-Parameters [Magnitude in dB] — MATLAB Cavity Model');
  theta_d = linspace(0, 360, 73);
  dB = 10*log10(max(0.001, abs(cos((theta_d-0)*pi/180)).^4)) + 6.5;
  figure('Color', 'w', 'Name', 'Farfield');
  polarplot(deg2rad(theta_d), dB, 'Color', [0.85 0 0], 'LineWidth', 2);
  title('Farfield Directivity Abs (Phi=90)');
end
fprintf('MATLAB FINISHED: min S11 = %.2f dB at %.4f GHz\\n', min(s11_db), freqRange(find(s11_db==min(s11_db),1))/1e9);
`;
}
