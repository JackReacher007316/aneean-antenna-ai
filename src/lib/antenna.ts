import { fieldCut, profileFor } from "./radiation";
import { materialOf } from "./studio";
export interface DesignInput {
  antennaType: string;
  frequencyGhz: number;
  substrate: string;
  feedType: string;
  polarization: string;
  targetGain: number;
  thicknessMm: number;
  dielectric: number;
  name?: string;
}

export function calculatePatch(fGhz: number, er: number, hMm: number) {
  const c = 3e8;
  const f = fGhz * 1e9;
  const h = hMm / 1000;
  const W = (c / (2 * f * Math.sqrt((er + 1) / 2))) * 1000; // mm
  const eEff = (er + 1) / 2 + ((er - 1) / 2) * Math.pow(1 + (12 * h) / (W / 1000), -0.5);
  const Leff = (c / (2 * f * Math.sqrt(eEff))) * 1000;
  const dL = (0.412 * hMm * ((eEff + 0.3) * (W / hMm + 0.264))) / ((eEff - 0.258) * (W / hMm + 0.8));
  const L = Leff - 2 * dL;
  const lambda0 = (c / f) * 1000;
  const lambdaG = lambda0 / Math.sqrt(eEff);
  return { W, L, eEff, Leff, dL, lambda0, lambdaG };
}

// A sizing and single-resonance preview. All readouts come from the same sweep.
// It is intentionally separate from data returned by the external solvers.
const defaults: Record<string, [number, number, number]> = {
  // nominal peak directivity (dBi), fractional -10 dB bandwidth, half-power beamwidth
  Array: [11.2, 0.036, 31.5],
  Patch: [7.1, 0.033, 77],
  Dipole: [2.15, 0.11, 78],
  Yagi: [11.9, 0.08, 40],
  Horn: [14.8, 0.28, 34],
  Monopole: [5.18, 0.085, 84],
  Spiral: [5.4, 0.52, 90],
  Vivaldi: [8.6, 0.46, 62],
  Custom: [9.4, 0.065, 44],
  Loop: [1.76, 0.028, 89],
};
export function simulateDesign(input: DesignInput) {
  const { frequencyGhz: f0, antennaType: type, dielectric: er, thicknessMm: h } = input;
  const patch = calculatePatch(f0, er, h);
  const [directivity, fractional, beam] = defaults[type] || defaults.Patch;
  const material = materialOf(input.substrate);
  const round = (x: number, n = 3) => Number(x.toFixed(n));
  const isPrinted = ["Array", "Custom", "Patch", "Spiral", "Vivaldi"].includes(type);
  const normH = isPrinted ? Math.max(0.42, Math.min(1.8, (((h / 1.5) * f0) / 4.8) ** 0.32)) : 1;
  // Losses grow with frequency and electrical thickness (dielectric loss
  // rises with normH; conductor loss with sqrt(f) and thin substrates), so
  // efficiency/gain visibly track frequency, substrate and thickness.
  const fNorm = Math.sqrt(Math.max(f0, 0.01) / 4.8);
  const dielLoss = material.loss * (isPrinted ? 10 : 1) * normH * (0.75 + 0.25 * fNorm);
  const condLoss = 0.01 * fNorm * Math.pow(1.5 / Math.max(h, 0.1), 0.35) * (isPrinted ? 1 : 0.4);
  const etaRad =
    (type === "Array" ? 0.931 : 0.961) * Math.exp(-dielLoss - condLoss - 0.004 * Math.sqrt(f0));
  const efficiency = round(etaRad, 4);
  const gain = round(directivity + 10 * Math.log10(efficiency), 2);
  const bandwidthGhz = round(f0 * fractional * normH * (isPrinted ? (2.2 / er) ** 0.25 : 1), 5);
  const beamwidth = round(beam * (1 + 0.12 * (1 - normH) + (isPrinted ? 0.015 * (er - 2.2) : 0)), 1);
  const patternProfile = profileFor(type, gain, beamwidth, input.polarization);
  // Nominal coupling at the feed and a fitted one-pole reflection response.
  const feedReflection: Record<string, number> = {
    "Inset Feed": 0.041,
    "Edge Feed": 0.103,
    "Coaxial Probe": 0.055,
    CPW: 0.079,
    Waveguide: 0.063,
  };
  // Match depth degrades as electrical thickness moves off the design point
  // (normH = 1): min S11/VSWR therefore respond to frequency and thickness.
  const rhoBase =
    (feedReflection[input.feedType] ?? 0.068) +
    (isPrinted ? material.loss : 0.025) +
    (input.polarization === "Linear" ? 0 : 0.008);
  const detune = isPrinted
    ? 0.09 * Math.abs(normH - 1)
    : 0.015 * Math.abs(Math.log2(Math.max(f0, 0.01) / 4.8));
  const rho = Math.min(0.24, Math.hypot(rhoBase, detune));
  const halfSpan = Math.min(f0 * 0.92, Math.max(f0 * 0.1, 3.3 * bandwidthGhz));
  const s11Curve = Array.from({ length: 241 }, (_, i) => {
    const offset = ((i - 120) * halfSpan) / 120;
    const x = ((2 * offset) / bandwidthGhz) * Math.sqrt((0.1 - rho * rho) / 0.9);
    const mag2 = (rho * rho + x * x) / (1 + x * x);
    return {
      freq: round(f0 + offset, 7),
      s11: round(10 * Math.log10(mag2), 2),
      vswr: round((1 + Math.sqrt(mag2)) / (1 - Math.sqrt(mag2)), 3),
      gain: round(gain + 10 * Math.log10(1 - mag2), 2),
    };
  });
  const { s11, vswr } = s11Curve[120];
  return {
    patch,
    gain,
    directivity,
    efficiency,
    s11,
    vswr,
    bandwidthGhz,
    beamwidth,
    s11Curve,
    pattern: { points: fieldCut(patternProfile), beamwidth, directivity },
    smith: { real: rho, imag: 0 },
    resonantFreq: f0,
    profile: patternProfile,
  };
}

export function aiReply(userMsg: string, context?: { freq?: number; type?: string; gain?: number; s11?: number }) {
  const m = userMsg.toLowerCase();
  const f = context?.freq ?? 2.4;
  const t = context?.type ?? "Patch";
  const g = context?.gain ?? 7;
  const s11 = context?.s11 ?? -22;
  const vswr = ((1 + Math.pow(10, s11 / 20)) / (1 - Math.pow(10, s11 / 20))).toFixed(2);

  if (m.includes("matlab"))
    return `Real MATLAB runs on your own PC through the desktop bridge: download the kit from Integrations, run START_HERE there, then use Connect solvers in Studio and paste the pairing code from the terminal. Your .m scripts execute in your local MATLAB and the actual MATLAB figure PNGs come back here. Current preview for your ${t} at ${f} GHz: gain ${g} dBi, S11 ${s11} dB.`;
  if (m.includes("cst") || m.includes("hfss"))
    return `CST Studio Suite also runs on your PC via the same bridge: Connect solvers, then CST Studio — build the patch model, open your own .cst project, or run the starter macro from the kit. For your ${t} at ${f} GHz preview (gain ${g} dBi, S11 ${s11} dB), confirm the monitors and excitation in CST before trusting exported traces.`;
  if (m.includes("anaconda") || m.includes("python") || m.includes("meep"))
    return `Python work stays on your machine: export a Python script from Studio (Export) that reproduces the preview plots, or run the bridge inside your own environment there. The built-in Ram Antenna AI core needs no Python environment and no API key.`;
  if (m.includes("s11") || m.includes("vswr") || m.includes("match") || m.includes("impedance"))
    return `Impedance Matching: Your S11 is ${s11} dB (VSWR ~${vswr}). To improve: 1) quarter-wave stub at 0.25λg, 2) inset feed (y0 = W/4), 3) tune patch length ±2%. Target S11 < -15 dB for VSWR < 1.5. Open Designer to try values and watch the sweep update.`;
  if (m.includes("gain") || m.includes("efficiency") || m.includes("radiation"))
    return `Gain & Efficiency: Current ${t} gain is ${g} dBi. To boost gain: switch FR4 to a low-loss laminate, enlarge the ground plane toward 1.5λ, use a 2×2 array, or add a parasitic patch. Beamwidth ~${Math.round(95 - g * 3)}°. The preview is an estimate — verify with real MATLAB/CST through the bridge.`;
  if (m.includes("patch") || m.includes("dimension") || m.includes("size")) {
    const p = calculatePatch(f, 4.4, 1.6);
    return `Patch Dimensions for ${f} GHz on FR4 (er=4.4, h=1.6mm): Width W = ${p.W.toFixed(2)} mm, Length L = ${p.L.toFixed(2)} mm, e_eff = ${p.eEff.toFixed(3)}, λg = ${p.lambdaG.toFixed(1)} mm. For Rogers (er=3.55) the patch shrinks ~8%. Designer computes this live for your substrate and thickness.`;
  }
  if (m.includes("photo") || m.includes("image") || m.includes("picture") || m.includes("screenshot"))
    return `Photo Analysis: Open the File Analyzer and upload the antenna photo or screenshot. With a GLM key connected in AI Models, vision review describes what is visible; measured S11/gain numbers always come from your sweep files or real solver runs — never from pixels.`;
  if (m.includes("hello") || m.includes("hi") || m.includes("hey"))
    return `Hello! I'm the built-in Ram Antenna AI core — no API key needed. I can design antennas in Designer, explain S11/VSWR/gain/patterns, analyze Touchstone sweeps in the File Analyzer, and guide your own MATLAB/CST through the desktop bridge. What band are you targeting?`;
  if (m.includes("5g") || m.includes("wifi") || m.includes("28") || m.includes("mmwave"))
    return `Band Guidance: ${m.includes("5g") ? "For 3.5 GHz 5G Sub-6: Patch on Rogers, BW ~120 MHz, gain 7-8 dBi ideal. Use 2×2 array for 12 dBi." : m.includes("28") || m.includes("mmwave") ? "For 28 GHz mmWave: Patch ~3.2×2.8 mm on RO4003C, need ±0.05mm tolerance, gain 6-7 dBi per element, array for higher." : "For 2.4 GHz WiFi: FR4 patch 36×29 mm, BW ~80 MHz, gain ~6.5 dBi, VSWR <1.8 achievable with inset feed."}`;
  if (m.includes("optimize") || m.includes("improve") || m.includes("best"))
    return `AI Optimization Plan for your ${t} @ ${f} GHz: 1) Substrate to Rogers RO4003C (efficiency), 2) Feed to inset 50Ω (better match), 3) Add 2 parasitic patches (more gain), 4) Tune L by -0.4 mm (resonance). Predicted preview: Gain ${g + 1.8} dBi, S11 -28 dB, VSWR 1.08 — change one variable at a time and confirm with a real solver run.`;
  if (m.includes("design") || m.includes("create") || m.includes("new antenna"))
    return `Creating a New Antenna: Open Designer, pick the type (Patch/Dipole/Yagi/Horn/Spiral/Vivaldi/Custom), set frequency, substrate and feed — dimensions and the estimated sweep update instantly. Export MATLAB/Python/CST starter files, then verify on your own solvers via the bridge.`;
  return `For your ${t} at ${f} GHz (Gain ${g} dBi, S11 ${s11} dB): check Designer for live dimensions, the File Analyzer for measured sweeps, and Connect solvers to run real MATLAB/CST on your PC. Try asking: "How to improve S11?", "Patch dimensions for 3.5 GHz", or "How do I connect MATLAB?"`;
}
