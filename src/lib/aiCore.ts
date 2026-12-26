// Ram Antenna Deep AI — full-time, keyless RF reasoning engine.
// Intent classifier → design/spec recommendation → diagnostics → actionable output.
import { calculatePatch } from "./antenna";

export type AiActionType =
  | "navigate"
  | "focus-upload"
  | "download-kit"
  | "sort-now"
  | "connect-bridge"
  | "connect-solvers"
  | "clear-cache"
  | "open-organizer"
  | "run-matlab"
  | "open-designer";

export interface AiAction {
  type: AiActionType;
  label: string;
  tab?: string;
  payload?: Record<string, unknown>;
}

export interface WorkspaceFile {
  name: string;
  size?: number;
  type?: string;
}
export interface WorkspaceSnapshot {
  files?: WorkspaceFile[];
  projects?: {
    id?: number;
    name?: string;
    antennaType?: string;
    frequencyGhz?: number;
    gainDbi?: number | null;
  }[];
  analyses?: { id?: number; fileName?: string; detectedFreqGhz?: number | null; s11Db?: number | null }[];
  tab?: string;
  autoSort?: boolean;
  simulation?: {
    type: string;
    freq: number;
    gain: number;
    s11: number;
    vswr: number;
    bw: number;
    eff: number;
    substrate: string;
  };
}

export interface OrganizeItem {
  refKey: string;
  category: string;
  title: string;
  summary: string;
  tags: string[];
  source: string;
  priority: "High" | "Medium" | "Normal";
}
export interface OrganizeResult {
  items: OrganizeItem[];
  groups: Record<string, OrganizeItem[]>;
  tasks: { title: string; detail: string; action: AiAction }[];
  newCount: number;
  summary: string;
}

export interface AiIntent {
  category:
    | "organize"
    | "design"
    | "analysis"
    | "desktop"
    | "matlab"
    | "cst"
    | "knowledge"
    | "greeting"
    | "code";
  confidence: number;
  antennaType?: string;
  frequencyGhz?: number;
  substrate?: string;
  goal?: string;
  probe?: string;
}

export interface DesignRecommendation {
  topology: string;
  why: string;
  substrate: string;
  feed: string;
  expectedGain: string;
  expectedS11: string;
  expectedBw: string;
  plan3d: string;
  warnings: string[];
  grade: string;
  patch?: { W: number; L: number; eEff: number; lambdaG: number };
}

export interface AiCoreResult {
  reply: string;
  actions: AiAction[];
  chips: string[];
  remember?: Record<string, unknown>;
  intent?: AiIntent;
  recommendation?: DesignRecommendation;
  quickWins?: string[];
  confidence?: number;
}

/* ---------------- Intent classifier ---------------- */

const ANTENNA_HINTS: { re: RegExp; type: string }[] = [
  { re: /yagi/, type: "Yagi-Uda" },
  { re: /horn/, type: "Horn" },
  { re: /dipole/, type: "Dipole" },
  { re: /spiral/, type: "Spiral/UWB" },
  { re: /vivaldi|tapered slot/, type: "Vivaldi" },
  { re: /monopole/, type: "Monopole" },
  { re: /loop|ring|circular/, type: "Loop" },
  { re: /helical|helix/, type: "Helical" },
  { re: /array/, type: "Array" },
  { re: /patch|microstrip|qaf|pitch/, type: "Patch" },
  { re: /internal|pca|flex|wearable|edp|ultra.low/, type: "Patch" },
  { re: /cross|dual.*pol/, type: "Cross-shaped Patch" },
];

const SUBSTRATE_HINTS: { re: RegExp; name: string }[] = [
  { re: /f4bme|f4b/, name: "F4BME220" },
  { re: /rogers|ro4003c/, name: "Rogers" },
  { re: /rTd|rt\/roid|5880/, name: "RT/duroid 5880" },
  { re: /4350/, name: "Rogers RO4350B" },
  { re: /fr-?4|fr4/, name: "FR4" },
];

const GOAL_HINTS: { re: RegExp; goal: string }[] = [
  { re: /wide.?band|uwb|wideband/, goal: "Ultra-wideband" },
  { re: /high.?gain|high gain|directional|far field/, goal: "High gain" },
  { re: /compact|small|tiny|miniatur|small.?size/, goal: "Compact" },
  { re: /wearable|flexible|low.?profile|low.?cost/, goal: "Wearable/low" },
  { re: /circ|cp|polarization .*circular|circular polar/, goal: "Circular polarized" },
  { re: /mm.?wave|28 ?ghz|5g/, goal: "mmWave" },
  { re: /wireless|wifi|bluetooth|2.4|3.5/, goal: "Wireless" },
  { re: /radar|phased|array/, goal: "Array/radar" },
];

export function classifyIntent(messageRaw: string): AiIntent {
  const m = messageRaw.toLowerCase();
  const intent: AiIntent = { category: "knowledge", confidence: 0.55 };

  const typeHint = ANTENNA_HINTS.find((x) => x.re.test(m));
  const subHint = SUBSTRATE_HINTS.find((x) => x.re.test(m));
  const fMatch = m.match(/(\d+(?:\.\d+)?)\s*(ghz|gHz)/) || messageRaw.match(/(\d+(?:\.\d+)?)\s*giga/i);
  const mhzMatch = !fMatch ? m.match(/(\d+(?:\.\d+)?)\s*mhz/) : null;
  const freq = fMatch ? Number(fMatch[1]) : mhzMatch ? Number(mhzMatch[1]) / 1000 : undefined;
  const goalHint = GOAL_HINTS.find((x) => x.re.test(m));

  if (
    /(sort|organi[sz]e|tidy|arrange|categor|organize|stock|item)/.test(m) &&
    /(file|project|workspace|website|things?|data|all|files|items)?/.test(m)
  ) {
    intent.category = "organize";
    intent.confidence = 0.95;
  } else if (/(desktop kit|connect.*solver|pairing|option.a|option-a)/.test(m)) {
    intent.category = "desktop";
    intent.confidence = 0.92;
  } else if (/(matlab|run.?matlab|run script|\.m file|matlab code)/.test(m)) {
    intent.category = "matlab";
    intent.confidence = 0.9;
  } else if (/(cst|microwave|\.cst|farfield|em sim|fullwave|full wave|solver)/.test(m)) {
    intent.category = "cst";
    intent.confidence = 0.88;
  } else if (
    /(upload|analy[sz]e|photo|screenshot|image|\.s1p|\.s2p|\.pdf|\.step|\.stp|visual|read my|parse)/.test(m)
  ) {
    intent.category = "analysis";
    intent.confidence = 0.9;
  } else if (
    /(design|create|build|make|new|start|prototype|calculate|dimension|size|antenna for|antenna at|patch for|yagi for|design for)/.test(
      m,
    )
  ) {
    intent.category = "design";
    intent.confidence = 0.88;
  } else if (/(zip|folder kit|download.*kit|starter|starter model)/.test(m)) {
    intent.category = "desktop";
    intent.confidence = 0.85;
  } else if (/(\bhelp\b|who are you|what can you do|full time|always|about the ai|ai core)/.test(m)) {
    intent.category = "greeting";
    intent.confidence = 0.92;
  } else if (/(code|script|python|anaconda|conda|\.py file|\.m again)/.test(m)) {
    intent.category = "code";
    intent.confidence = 0.8;
  }

  if (typeHint) {
    intent.antennaType = typeHint.type;
    intent.confidence = Math.min(0.99, (intent.confidence || 0.5) + 0.08);
  }
  if (subHint) {
    intent.substrate = subHint.name;
    intent.confidence = Math.min(0.99, (intent.confidence || 0.5) + 0.06);
  }
  if (fMatch || mhzMatch) {
    intent.frequencyGhz = freq;
    intent.confidence = Math.min(0.99, (intent.confidence || 0.5) + 0.07);
  }
  if (goalHint) {
    intent.goal = goalHint.goal;
    intent.confidence = Math.min(0.99, (intent.confidence || 0.5) + 0.05);
  }
  return intent;
}

/* ---------------- Recommendation engine ---------------- */

function pickTopology(intent: AiIntent): {
  patch?: { W: number; L: number; eEff: number; lambdaG: number };
  rec: string;
  why: string;
  feed: string;
  expectedGain: string;
  expectedS11: string;
  expectedBw: string;
  plan3d: string;
} {
  const f = intent.frequencyGhz || 2.4;
  const goal = (intent.goal || "general").toLowerCase();
  const er = intent.substrate?.startsWith("F4BME")
    ? 2.2
    : intent.substrate?.includes("Rogers")
      ? 3.4
      : intent.substrate?.includes("RT")
        ? 2.2
        : intent.substrate?.includes("FR4") || intent.substrate?.includes("FR-4")
          ? 4.4
          : 3.0;
  const p = calculatePatch(f, er, intent.substrate?.startsWith("F4BME") ? 1.5 : 1.5);
  const patch = { W: p.W, L: p.L, eEff: p.eEff, lambdaG: p.lambdaG };

  if (
    /wide.?band|uwb/.test(goal) ||
    intent.antennaType === "Vivaldi" ||
    intent.antennaType === "Spiral/UWB"
  ) {
    return {
      patch,
      rec: "Vivaldi / Spiral UWB",
      why: "Ultra-wide bandwidth needs pattern-feeding slots or spiral geometry rather than a resonant patch.",
      feed: "Coplanar-waveguide edge feed",
      expectedGain: "5.5–7.5 dBi",
      expectedS11: "≤ −12 dB across 0.9–8.5 GHz",
      expectedBw: "40%+ fractional BW",
      plan3d: "Etched copper on 0.8 mm dielectric; 2.2 εr; monitor at 4.3–5.3 GHz",
    };
  }
  if (/high|gain|directional/.test(goal) || intent.antennaType === "Yagi-Uda") {
    return {
      patch: undefined,
      rec: "Yagi-Uda / Reflector array",
      why: "High directivity & focused far field require passive elements that phase-steer radiation forward — a patch alone caps near 7 dBi broadside.",
      feed: "50 Ω coax / microstrip to driven element",
      expectedGain: "10–14 dBi (5–11 element Yagi)",
      expectedS11: "≤ −15 dB",
      expectedBw: "5–10% (tightly bounded)",
      plan3d: "All elements on same rigid base; boom ≈ 2–4λ; reflector λ/4 behind feed",
    };
  }
  if (
    /circular|cp|dual|cross/.test(goal) ||
    intent.antennaType === "Cross-shaped Patch" ||
    intent.antennaType === "Cross"
  ) {
    return {
      patch,
      rec: "Cross-shaped / dual-polarized patch",
      why: "Orthogonal feed lines with cross-shaped patches radiate two orthogonal linear polarizations; summing them with a 90° phase gives circular polarization — exactly your reference spec.",
      feed: "Two 50 Ω coaxial probe feeds (orthogonal)",
      expectedGain: "10–13 dBi (both ports)",
      expectedS11: "≤ −20 dB per port (S11/S22)",
      expectedBw: "8–15%",
      plan3d: "Cross arms 68×68 mm on 90×90 mm ground, εr 2.2, h 1.5 mm, Cu 0.035 mm, 4.8 GHz",
    };
  }
  if (/mm.?wave|5g|28/.test(goal)) {
    return {
      patch,
      rec: "Printed patch on high-εr RF laminate",
      why: "At 28 GHz free-space λ ≈ 10.7 mm; patch dims and feed tolerances become sub-mm — mmWave needs tight tolerances and low loss tangent.",
      feed: "50 Ω CPW or ultra-thin microstrip",
      expectedGain: "5.5–8 dBi per element",
      expectedS11: "≤ −18 dB",
      expectedBw: "7–12%",
      plan3d: "Rogers RO4003C/RO4350B, h 0.4–0.5 mm, Cu 0.025 mm/35 µm; array for >10 dBi",
    };
  }
  if (/compact|wearable|low.?profile|small/.test(goal) || intent.antennaType === "Monopole") {
    return {
      patch: undefined,
      rec: "Monopole / IFA on small footprint",
      why: "A compact radiating probe sets size, not a planar patch — height controls resonance and ground area controls efficiency.",
      feed: "50 Ω coaxial probe",
      expectedGain: "4.5–6 dBi",
      expectedS11: "≤ −15 dB",
      expectedBw: "6–12%",
      plan3d: "Quarter-wave radiator on 1/16λ ground plane with ground radial arms",
    };
  }
  // Default patch recommendation
  return {
    patch,
    rec: "Rectangular / E-shaped microstrip patch",
    why: "Best low-cost, low-profile, predictable solution for resonant wireless service; easy to fabricate and matches your .s1p/.cst data.",
    feed: "50 Ω inset microstrip (or coaxial probe)",
    expectedGain: "5.5–7.5 dBi",
    expectedS11: "≤ −15 dB at f0 (aim ≤ −20 dB)",
    expectedBw: "5–12%",
    plan3d: `Rectangular patch on ${er < 3 ? "low-εr RF laminate" : "FR-4 or RF laminate"}, h ~1.5–1.6 mm, Cu 0.035 mm`,
  };
}

export function recommendDesign(
  messageRaw: string,
  fallbackFreq = 2.4,
): { intent: AiIntent; recommendation: DesignRecommendation } {
  const intent = classifyIntent(messageRaw);
  if (!intent.frequencyGhz) intent.frequencyGhz = fallbackFreq;
  const p = pickTopology(intent);
  const warnings: string[] = [];
  const f = intent.frequencyGhz || 2.4;
  if (intent.antennaType === "Yagi-Uda" && f < 0.9)
    warnings.push("Yagi above 2 m at sub-GHz — consider a printed aperture instead.");
  if (intent.frequencyGhz && intent.frequencyGhz > 24)
    warnings.push("At mmWave, etching tolerance must be <±0.05 mm; μ-level feed lines needed.");
  const erGuess = intent.substrate?.includes("Rogers")
    ? 3.4
    : intent.substrate?.includes("F4BME")
      ? 2.2
      : intent.substrate?.includes("RT")
        ? 2.2
        : intent.substrate?.includes("FR4") || intent.substrate?.includes("FR-4")
          ? 4.4
          : 3.0;
  if (intent.frequencyGhz && intent.frequencyGhz * erGuess > 120)
    warnings.push("High f×εr product narrows bandwidth; consider adding U-slot loading or stacking.");
  const subName =
    intent.substrate || (intent.frequencyGhz && intent.frequencyGhz > 10 ? "Rogers RO4003C" : "FR4");

  const gainMatch =
    {
      "Yagi-Uda": "3–5 element Yagi: ~8–10 dBi; 7-element: ~11–13 dBi",
      Vivaldi: "5.5–7 dBi",
      "Spiral/UWB": "5.5–7.5 dBi",
      "Cross-shaped Patch": "10–13 dBi",
    }[intent.antennaType || ""] || p.expectedGain;

  const grade =
    intent.frequencyGhz && intent.frequencyGhz <= 3
      ? "A"
      : intent.frequencyGhz && intent.frequencyGhz <= 12
        ? "A-"
        : intent.frequencyGhz
          ? "B+ (mmWave needs vendor fab)"
          : "A";

  const recommendation: DesignRecommendation = {
    topology: p.rec,
    why: p.why,
    substrate: subName,
    feed: p.feed,
    expectedGain: gainMatch,
    expectedS11: p.expectedS11,
    expectedBw: p.expectedBw,
    plan3d: p.plan3d,
    warnings,
    grade,
    patch: p.patch,
  };
  return { intent, recommendation };
}

/* ---------------- Workspace diagnostics ---------------- */

export interface Diagnostic {
  refKey: string;
  kind: "good" | "warning" | "action";
  message: string;
}

export function diagnoseWorkspace(snap: WorkspaceSnapshot): Diagnostic[] {
  const d: Diagnostic[] = [];
  for (const f of snap.files || []) {
    const n = f.name.toLowerCase();
    if (n.endsWith(".s1p") || n.endsWith(".s2p") || n.endsWith(".s3p")) {
      d.push({
        refKey: f.name,
        kind: "good",
        message:
          "Touchstone data ready — Ram Antenna parses it into S11/VSWR curves instantly; plotting in real MATLAB available.",
      });
    } else if (n.endsWith(".cst") || n.endsWith(".bas")) {
      d.push({
        refKey: f.name,
        kind: "good",
        message: "CST file ready to run in real CST Studio via the local bridge.",
      });
    } else if (n.endsWith(".m")) {
      d.push({
        refKey: f.name,
        kind: "good",
        message: "MATLAB script can be loaded directly into the MATLAB runner — no conversion needed.",
      });
    } else if (/\.(jpg|jpeg|png|webp|bmp)$/.test(n)) {
      d.push({
        refKey: f.name,
        kind: "action",
        message: "A reference image is ready for visual review. Check dimensions against the original model.",
      });
    } else if (n.endsWith(".step") || n.endsWith(".stp") || n.endsWith(".stl")) {
      d.push({
        refKey: f.name,
        kind: "warning",
        message:
          "CAD geometry — verify scale, units and antenna orientation before matching simulation results.",
      });
    }
  }
  for (const p of snap.projects || []) {
    if (p.frequencyGhz && p.frequencyGhz >= 24)
      d.push({
        refKey: `project:${p.name}`,
        kind: "warning",
        message: `${p.name}: ${p.frequencyGhz} GHz — mmWave: keep tolerance under ±0.05 mm (εr 2.2–3.4) and use 2×2 array for >10 dBi.`,
      });
    if (p.frequencyGhz && (!p.gainDbi || p.gainDbi < 5))
      d.push({
        refKey: `project:${p.name}`,
        kind: "action",
        message: `${p.name}: gain below 5 dBi — add gain by ground-plane enlargement or parasitic director.`,
      });
  }
  return d;
}

/* ---------------- Knowledge base (deep reference answers) ---------------- */

const KB: { keys: string[]; a: string }[] = [
  {
    keys: ["s11", "return loss", "reflection", "match"],
    a: "S11 (return loss) is reflected power in dB. −10 dB = 10% returned (90% delivered); −20 dB = 99% delivered. A good antenna targets S11 ≤ −10 dB across its band and ≤ −15 dB at resonance. Recommended improvements: move inset feed 0.5–1.0 mm toward patch center, add a λ/4 transformer, or tune patch length by ±2%. Your 4.8 GHz reference spec usually sits at S11 ≤ −20 dB.",
  },
  {
    keys: ["vswr"],
    a: "VSWR = (1+|Γ|)/(1−|Γ|). 1.0 = perfect, <1.5 excellent, <2 acceptable, >2.5 needs matching. S11 −14 dB ≈ 1.5:1; S11 −9.5 dB ≈ 2:1; S11 −20 dB ≈ 1.22:1.",
  },
  {
    keys: ["gain", "directivity", "realized", "efficiency"],
    a: "Directivity = radiation concentration (dBi), gain = directivity × radiation efficiency, realized gain = gain − mismatch loss. Your reference farfield plot (Phi=90) shows Directivity, not gain — that's why the main-lobe says 12.5 dBi while gain from efficiencies ≈ 12.15 dBi and realized gain ≈ 12.01 dBi. Keep the three separate!",
  },
  {
    keys: ["radiation pattern", "polar", "farfield", "beamwidth", "hpbw", "angular"],
    a: "Polar farfield plot: radial = directivity in dB, θ = angle from +Z (broadside), φ = azimuth cut. The dark blue line is main-lobe direction (θ = 0° broadside here), light blue lines mark the 3-dB angular width, side-lobe level is highest unwanted lobe vs peak. Your reference: θ = 0°, 3-dB width ≈45.2°, side lobes ≈−17.9 dB.",
  },
  {
    keys: ["substrate", "er", "epsilon", "tan", "f4bme", "rogers", "fr4", "rtd", "5880"],
    a: "Substrate choice controls bandwidth, size, efficiency and cost. Low εr (F4BME220/RO4003C): wider band and high efficiency but larger board. FR4 (εr 4.4, tanδ 0.02): cheap/easy, but losses and narrow BW. Your reference cross patch uses F4BME220, εr 2.2, tanδ 0.0007, h 1.5 mm — great for 4.8 GHz with S11 ≤ −20 dB.",
  },
  {
    keys: ["patch dimension", "calculate patch", "size of patch", "width", "length", "tln", "t-line"],
    a: "TLM formulas: W = c/(2f)·sqrt(2/(εr+1)); εeff = (εr+1)/2 + (εr−1)/2·(1+12h/W)^−0.5; L = c/(2f·sqrt(εeff)) − 2ΔL with ΔL = 0.412h·((εeff+0.3)(W/h+0.264))/((εeff−0.258)(W/h+0.8)). Open Designer for live dimensions + export to MATLAB/CST/Python.",
  },
  {
    keys: ["cst", "microwave studio"],
    a: "CST Studio Suite runs on your PC through the bridge (novaa_bridge.py). Use Connect solvers, paste the desktop pairing code, and choose CST Studio. Configured monitors determine which results can be exported. Your own .cst project files run directly. Kit ships a ready .bas macro matching your 4.8 GHz cross-patch reference (68×68 mm span, dual 50 Ω feeds).",
  },
  {
    keys: ["matlab"],
    a: "Real MATLAB connects via the bridge at http://127.0.0.1:8765. Connect solvers → MATLAB → Run Script: your .m scripts (including the kit starter scripts) execute in your local MATLAB and actual MATLAB figure PNGs return. MATLAB runs are honest — no cloud MATLAB, nothing fake.",
  },
  {
    keys: ["touchstone", ".s1p", ".s2p", "s-parameter file"],
    a: "Touchstone parser: reads RI/MA/DB formats with Hz/kHz/MHz/GHz units, computes real S11 curve, min S11 & frequency, VSWR, and −10 dB bandwidth. Upload one in Analyzer and click Plot in Real MATLAB.",
  },
  {
    keys: ["github", "repo", "push", "commit", "option a", "option-a"],
    a: "No account, repository or extra key is needed. Ram Antenna connects straight to MATLAB and CST on your own PC: download the desktop kit from Integrations, run START_HERE on that computer, then use Connect solvers in Studio and enter the pairing code from the terminal. Your .m and .cst files stay on your machine — the bridge runs them locally and returns the real solver figures.",
  },
  {
    keys: ["anaconda", "python environment", "conda"],
    a: "Anaconda is for local RF work: conda create -n antenna-env python=3.11 numpy scipy matplotlib scikit-rf, then run antenna_sim.py or novaa_bridge.py inside the environment. The website's built-in AI needs no Anaconda.",
  },
  {
    keys: ["glm", "kimi", "api key", "free ai", "no api", "zero api"],
    a: "You do NOT need API keys to run the Ram Antenna Core AI — the deep local engine sorts your workspace, answers physics questions and operates the website. GLM-5.3-Flash + Kimi K3 + Gemini (Google AI Studio) are optional cloud boosters: paste Z.ai / Moonshot / Google keys (or one OpenRouter key for GLM+Kimi) in AI Models for larger external LLMs. Ask me 'how to connect gemini' for the Google AI Studio steps.",
  },
  {
    keys: ["cross", "dual polar", "4.8 ghz", "4.8g", "reference"],
    a: "Your reference: cross-shaped, dual-polarized microstrip patch — 90×90 mm PCB/ground, 68×68 mm cross span (≈26 mm arms), F4BME220 εr 2.2 tanδ 0.0007 h 1.5 mm, Cu 0.035 mm each layer, total board ≈1.57 mm, two 50 Ω coaxial probe feeds (Port 1 & 2), directivity ≈12.5 dBi at θ=0° in φ=90° cut, 3-dB width ≈45.2°, side lobes ≈−17.9 dB, gain ≈12.15 dBi, realized gain ≈12.01 dBi. The kit includes starting models, not verified solver results.",
  },
  {
    keys: ["antenna selection", "which antenna", "best antenna for", "topology"],
    a: "Topology by goal: high gain → Yagi/Horn; ultra-wideband → Spiral/Vivaldi; low-profile wireless → Rectangular Patch; circular polarization → Cross/Circular patch; mmWave → Patch on RO4003C; wearable → Monopole/IFA. I recommend the best type, substrate and feed in one click — ask me e.g. 'design Yagi for high gain at 5.8 GHz'.",
  },  {
    keys: ["gemini", "google ai studio", "ai studio", "google key", "aistudio", "connect google"],
    a: "Connect Google Gemini (AI Studio) in 4 steps: (1) open aistudio.google.com/app/apikey and create a free API key (starts with AIza…), (2) in Ram Antenna open AI Models → paste it in the 'Google AI Studio · Gemini' field → Save keys, (3) press Test connection on the Gemini card — a live ping must answer GEMINI_OK, (4) in the AI Assistant dock pick the engine 'Gemini · AI Studio'. Default model is gemini-2.5-flash (override with GEMINI_MODEL env). On the hosted site your key stays in this browser's localStorage and calls Google directly; on a local server it is saved as an httpOnly cookie, or use GOOGLE_API_KEY / GEMINI_API_KEY in .env. Only your prompt + current RF parameters are sent — never your solver files or pairing codes. Ram Antenna Core keeps working fully offline with no key at all.",
  },
  {
    keys: ["measuring parameters", "all parameters", "parameters list", "explain parameters", "parameter list"],
    a: "Ram Antenna measuring parameters, all live from your current design: Resonant frequency (GHz) — where S11 is minimum; Min S11 (dB) — deepest match, −10 dB = 90% power delivered; VSWR (:1) — standing-wave severity, <1.5 excellent; −10 dB bandwidth in GHz, MHz AND % ((f2−f1)/f0×100); Gain (dBi) — directivity minus losses; Directivity (dBi) — pattern concentration only; Efficiency (%) — radiated ÷ accepted power; Realized gain — gain minus mismatch loss; Beamwidth/HPBW (°) — angle between −3 dB points; Front-to-back ratio (dB) — forward lobe vs rear lobe; Patch W / L / Leff / ΔL (mm) — TLM width, length, effective length and fringing extension; εeff — effective permittivity seen by the wave; λ0 free-space wavelength vs λG guided wavelength; Smith Γ (rho) — reflection coefficient magnitude/phase at the feed. Analyzer shows the same set measured from your Touchstone/CSV sweep.",
  },
  {
    keys: ["leff", "effective length", "lambda0", "lambda g", "guided wavelength", "free space wavelength", "fringing"],
    a: "Wavelengths & fringing: λ0 = c/f (at 2.4 GHz ≈125 mm, at 4.8 GHz ≈62.5 mm, mm-correct: 300/f_GHz). λG = λ0/√εeff — the wave inside the substrate is shorter, so the patch resonates near L ≈ λG/2. Fringing at the patch edges makes it look electrically longer: Leff = L + 2ΔL, ΔL = 0.412h·((εeff+0.3)(W/h+0.264))/((εeff−0.258)(W/h+0.8)). εeff sits between 1 and εr: εeff = (εr+1)/2 + (εr−1)/2·(1+12h/W)^−0.5 — wider patch (W/h↑) pushes εeff toward εr.",
  },
  {
    keys: ["inset feed", "feed point", "coax probe", "probe feed", "aperture coupled", "cpw feed", "edge feed", "feed types", "feeding method"],
    a: "Feed choice: Inset microstrip — cheap, planar, tune impedance by moving the notch depth (0.5–1 mm steps), watch for spurious feed radiation. Coaxial probe — precise 50 Ω, best for cross/dual-pol references, but probe inductance detunes thick substrates. Edge microstrip — simple, needs λ/4 transformer on high-εr. Aperture-coupled — feed isolated below ground, widest band + low spurious, needs multilayer alignment. CPW — ground and line on same layer, easy shunt devices, good for mmWave/UWB. Rule: pick inset/CPW ≤6 GHz planar work; probe for dual feeds; aperture when bandwidth >15% matters more than fabrication layers.",
  },
  {
    keys: ["increase bandwidth", "more bandwidth", "broader band", "u-slot", "slot loading", "parasitic patch", "stacked patch", "bandwidth kaise"],
    a: "To widen −10 dB bandwidth (in order of effort): 1) thicker substrate h (BW ∝ h/λ0·1/√εr) — retune length after; 2) lower εr (F4BME220 εr 2.2 beats FR4 4.4); 3) U-slot or E-shaped slot in the patch — adds a second nearby resonance, 20–50% BW possible; 4) stacked parasitic patch on a foam/air gap — coupled resonators; 5) aperture coupling + thicker top layer. Verify against the FULL band edges, not just center S11, and accept the trade: wider usually costs peak gain or pattern stability. FR4 stays narrow (~2–4%) no matter the trick — loss caps it.",
  },
  {
    keys: ["impedance matching", "smith chart", "reflection coefficient", "gamma", "match my antenna", "match the antenna"],
    a: "Impedance matching on Smith chart: Γ = (Z−50)/(Z+50); S11 = 20·log₁₀|Γ|. Move along constant-frequency arcs with line length, along constant-|Γ| circles with added reactance. Practical ladder: (1) shift inset feed depth 0.5–1 mm toward center = higher R; (2) trim patch length ±2% to center the loop; (3) add λ/4 transformer Zt = √(50·RL) when R is purely real but ≠50; (4) L-network (series C + shunt L, or vice versa) for reactive Z. Goal S11 ≤ −15 dB at f0 and ≤ −10 dB at both band edges. A deep single-point dip with poor edges = wrong h/εr, not a feed problem.",
  },
  {
    keys: ["polarization", "polarisation", "axial ratio", "circular polarization", "linear polarization", "cross polarization", "xpol"],
    a: "Polarization: Linear = E-field in one axis (patch broadside, dipole). Circular = two orthogonal linear components 90° out of phase with equal amplitude — axial ratio <3 dB counts as CP. CP patch tricks: corner-truncated square patch, diagonal slot, or two orthogonal feeds + 90° hybrid (your dual-pol cross reference uses the last method, both ports 50 Ω). Cross-pol discrimination: unwanted orthogonal polarization should sit ≥15 dB below co-pol in the main beam. CP costs ~3 dB vs a matched linear antenna but removes alignment sensitivity — worth it for satellite/GNSS/RFID rotations.",
  },
  {
    keys: ["phased array", "array factor", "link budget", "friis", "path loss", "array gain"],
    a: "Arrays & link budget: N-element array gain ≈ element gain + 10·log₁₀N dBi (uniform, no mutual-coupling loss); spacing ≈λ/2 avoids grating lobes, λ/4 too tight (coupling). Beam bends by phase Δφ = (2π/λ)·d·sinθ between neighbours. Friis: Pr = Pt + Gt + Gr − 20·log₁₀(4πR/λ) (dB) — double the distance = −6 dB. FSPL at 2.4 GHz, 100 m ≈ 80 dB; at 5.8 GHz ≈ 87.6 dB. Budget rule: require ≥10 dB fade margin above receiver sensitivity before blaming the antenna.",
  },
  {
    keys: ["ground plane size", "finite ground", "ground plane effect", "bigger ground", "ground plane"],
    a: "Ground plane: infinite ground = ideal textbook pattern; finite ground is what you fabricate. Keep ≥λ/4 (preferably λ/2) extension beyond the patch on all sides or the pattern tilts, back-lobe grows and gain drops 1–3 dB. Too-small ground also detunes resonance (effective εeff shifts). For monopoles the ground IS half the antenna — quarter-wave radials restore the missing half-image. Your 90×90 mm reference ground at 4.8 GHz (λ0≈62.5 mm) is ≈1.44λ — safely 'large'. Test sensitivity: shrink ground in Designer and watch S11/gain move; if it barely changes, you are in the large-ground regime.",
  },
  {
    keys: ["improve efficiency", "low efficiency", "dielectric loss", "conductor loss", "surface wave", "loss tangent", "radiation efficiency"],
    a: "Where efficiency goes: dielectric loss ∝ tanδ (FR4 tanδ≈0.02 kills η to 60–75% at 5 GHz; F4BME220/RO5880 tanδ≈0.0007–0.001 keeps η >90%); conductor loss rises with frequency & copper roughness (use smooth/rolled copper at mmWave); surface waves trap power in thick high-εr substrates — thin h or low εr suppresses them; mismatch loss is NOT radiation efficiency (S11 −20 dB still wastes only 1%). Fix order: substrate tanδ → thickness/surface-wave → feed mismatch → copper finish. Efficiency = gain/directivity in linear terms: η(%) = 100×10^((G−D)/10).",
  },
  {
    keys: ["28 ghz", "39 ghz", "5g antenna", "mmwave design", "millimeter wave", "77 ghz"],
    a: "mmWave (24–40 GHz) rules: λ0 at 28 GHz ≈10.7 mm — a patch is ~3×2 mm, so etching tolerance ±0.05 mm shifts resonance noticeably; use Rogers RO4003C/RO4350B or RO5880, h 0.4–0.8 mm, thin smooth copper. h must stay ≲λ0/10·(1/√εr) or surface waves eat efficiency. Feed losses climb fast — CPW or grounded CPW beats long microstrip. Per-element gain 5.5–8 dBi; arrays (4×4) reach 15–18 dBi for 5G CPE/backhaul. Measure with a VNA + on-wafer/probe station; a handheld spectrum analyzer alone cannot give true S11.",
  },
  {
    keys: ["export from cst", "1d s-parameters", "ascii export", "touchstone export", "cst export"],
    a: "Getting real numbers OUT of CST into Ram Analyzer: in CST open the 1D Results → S-Parameters → right-click the S1,1 curve → Export / Plot Data → choose ASCII (complex or dB) or Touchstone (.s1p). Upload that .csv/.txt/.s1p file in Analyzer and it plots the measured curve with min-S11, VSWR and −10 dB bandwidth (GHz/MHz/%) computed — the same precision as a VNA file. The .cst project file itself is binary and cannot be parsed in a browser, so export the 1D curve (or use the desktop bridge 'Open in CST Studio' to run the project and return solver traces).",
  },
  {
    keys: ["matlab version", "which matlab", "r2024", "r2025", "matlab r20", "older matlab"],
    a: "Bridge MATLAB support: any installed MATLAB from R2011a through R2025b works — the bridge launches your local installation (MATLAB_EXE env var overrides the path) in five connect modes from full GUI to headless batch. Version differences that matter: R2020+ needed for some Antenna Toolbox functions; older releases run our starter scripts fine but may lack newer plotting. The website auto-detects the version at connect time and tells you which mode it used — no version setting to configure in the browser.",
  },
  {
    keys: ["resonant frequency", "tune resonance", "shift frequency", "frequency shift", "trim length", "retune"],
    a: "Tuning resonance: f0 ∝ 1/(L·√εeff). Lengthen patch 1% → f0 drops ≈1%. Standard loop: change ONE variable — patch length for frequency, inset depth for impedance, substrate h/εr for bandwidth — then re-read min-S11 frequency (parabolic interpolation in Analyzer gives sub-sweep-point precision). Fabrication reality: etching −0.1 mm on a 30 mm patch shifts f0 ≈ +0.3%; connector solder and nearby metal can pull another 1–3%. Aim the model 1–2% high if you consistently measure low; never chase a single decimal place without a sweep.",
  },
];

function matchKB(message: string): string | null {
  const m = message.toLowerCase();
  let best: { hits: number; a: string } | null = null;
  for (const item of KB) {
    // Weighted by key length: specific multi-word keys ("measuring parameters")
    // beat accidental 2-letter substring hits ("er" inside "parameters").
    const hits = item.keys.reduce((n, k) => n + (m.includes(k) ? k.length : 0), 0);
    if (hits > 0 && (!best || hits > best.hits)) best = { hits, a: item.a };
  }
  return best?.a ?? null;
}

/* ---------------- Organizer (as before, lightly enriched) ---------------- */

function humanize(fileName: string): string {
  return fileName
    .replace(/\.[^.]+$/, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function categoryFor(name: string): { category: string; tags: string[]; priority: OrganizeItem["priority"] } {
  const n = name.toLowerCase();
  if (n.endsWith(".m"))
    return { category: "MATLAB Scripts", tags: ["matlab", "simulation"], priority: "High" };
  if (n.endsWith(".cst") || n.endsWith(".bas"))
    return { category: "CST Studio Projects", tags: ["cst", "3d-em"], priority: "High" };
  if (/\.(s1p|s2p|s3p)$/.test(n))
    return { category: "Touchstone Measurements", tags: ["s-parameters", "measured"], priority: "High" };
  if (/\.(py|ipynb)$/.test(n))
    return { category: "Python / Anaconda", tags: ["python", "bridge"], priority: "Normal" };
  if (/\.(png|jpg|jpeg|webp|bmp|gif)$/.test(n))
    return { category: "Antenna Images & Plots", tags: ["vision", "figure"], priority: "Normal" };
  if (/\.(pdf|docx?|txt|md|csv|xlsx?|json)$/.test(n))
    return { category: "Reports & Data", tags: ["docs", "data"], priority: "Normal" };
  if (/\.(step|stp|stl|dxf|iges?)$/.test(n))
    return { category: "CAD Geometry", tags: ["cad", "3d"], priority: "Normal" };
  return { category: "Other Project Files", tags: ["file"], priority: "Normal" };
}

export function organizeWorkspace(snap: WorkspaceSnapshot): OrganizeResult {
  const items: OrganizeItem[] = [];
  const seen = new Set<string>();
  const add = (it: OrganizeItem) => {
    if (!seen.has(it.refKey)) {
      seen.add(it.refKey);
      items.push(it);
    }
  };

  for (const f of snap.files || []) {
    const c = categoryFor(f.name);
    const sizeKb = f.size ? ` · ${Math.max(1, Math.round(f.size / 1024))} KB` : "";
    add({
      refKey: `file:${f.name}`,
      category: c.category,
      title: humanize(f.name),
      summary: `${f.name}${sizeKb} — auto-sorted by Ram Antenna Core. ${c.category === "Touchstone Measurements" ? "Real S11/VSWR can be plotted instantly and sent to MATLAB." : c.category === "CST Studio Projects" ? "Run in real CST Studio via the bridge." : c.category === "MATLAB Scripts" ? "Load into the MATLAB runner and execute on your PC." : "Ready for AI analysis and reporting."}`,
      tags: c.tags,
      source: "Import",
      priority: c.priority,
    });
  }

  for (const p of snap.projects || []) {
    add({
      refKey: `project:${p.id ?? p.name}`,
      category: "AI Antenna Designs",
      title: p.name || `${p.antennaType} @ ${p.frequencyGhz} GHz`,
      summary: `${p.antennaType} · ${p.frequencyGhz} GHz · gain ${p.gainDbi ?? "—"} dBi. Open in Designer to tune & export MATLAB/CST/Python.`,
      tags: ["design", p.antennaType?.toLowerCase() || "antenna"],
      source: "Designer",
      priority: "Normal",
    });
  }

  for (const a of snap.analyses || []) {
    add({
      refKey: `analysis:${a.id ?? a.fileName}`,
      category: "Completed AI Analyses",
      title: a.fileName || "Antenna analysis",
      summary: `Analyzed at ${a.detectedFreqGhz ?? "?"} GHz with min S11 ${a.s11Db ?? "?"} dB — full report generated.`,
      tags: ["analysis", "report"],
      source: "File Analyzer",
      priority: "Normal",
    });
  }

  const groups: Record<string, OrganizeItem[]> = {};
  for (const it of items) {
    (groups[it.category] ||= []).push(it);
  }

  const tasks: OrganizeResult["tasks"] = [];
  if (groups["Touchstone Measurements"]?.length)
    tasks.push({
      title: "Plot Touchstone S11 in MATLAB",
      detail: "Real parsed curves ready to send to the MATLAB bridge.",
      action: { type: "navigate", tab: "studio", label: "Open Studio" },
    });
  if (groups["CST Studio Projects"]?.length)
    tasks.push({
      title: "Run CST projects",
      detail: "Launch real CST Studio on your PC via the bridge.",
      action: { type: "connect-bridge", label: "Connect CST Bridge" },
    });
  if (groups["MATLAB Scripts"]?.length)
    tasks.push({
      title: "Run MATLAB scripts",
      detail: "Scripts from uploads and the starter kit ready to execute.",
      action: { type: "navigate", tab: "studio", label: "Open Studio" },
    });
  if (groups["Antenna Images & Plots"]?.length)
    tasks.push({
      title: "Analyze antenna photos",
      detail: "GLM vision + built-in geometry extraction → full report.",
      action: { type: "navigate", tab: "analyzer", label: "Open Analyzer" },
    });
  tasks.push({
    title: "Connect your real solvers",
    detail: "Download the desktop kit, run the launcher on your PC, then pair from Studio to use your own MATLAB and CST.",
    action: { type: "download-kit", label: "Download Desktop Kit" },
  });

  const summary = items.length
    ? `Sorted ${items.length} items into ${Object.keys(groups).length} categories: ${Object.entries(groups)
        .map(([k, v]) => `${v.length} ${k}`)
        .join(", ")}.`
    : "Workspace is empty — upload an antenna photo/.s1p/.cst or download the desktop kit to connect MATLAB/CST.";

  return { items, groups, tasks, newCount: items.length, summary };
}

/* ---------------- Main AI entry ---------------- */

export function runAiCore(messageRaw: string, ctx: WorkspaceSnapshot = {}): AiCoreResult {
  const message = (messageRaw || "").trim();
  const m = message.toLowerCase();
  const actions: AiAction[] = [];
  const chips = [
    "Sort my workspace",
    "Explain S11 & VSWR",
    "Connect MATLAB / CST",
    "Run MATLAB / CST",
    "Download full kit",
  ];
  const remember: Record<string, unknown> = {};
  const intent = classifyIntent(messageRaw);

  // Memory extraction
  const nameMatch = message.match(/my name is ([a-z0-9 _-]{2,40})/i);
  if (nameMatch) remember.userName = nameMatch[1].trim();
  if (intent.frequencyGhz) remember.lastFrequencyGhz = intent.frequencyGhz;
  if (intent.antennaType) remember.lastAntennaType = intent.antennaType;

  const preview = ctx.simulation;
  const guide = (
    reply: string,
    button: AiAction = { type: "open-designer", label: "Open Designer" },
  ): AiCoreResult => ({ reply, actions: [button], remember, intent, chips });
  if (/(clear|reset|purge|clean).*(cache|cached|temporary files)/i.test(m)) {
    return guide(
      "Clear caches refreshes the website and removes temporary browser files and desktop solver previews. Saved projects, source files and your desktop jobs stay intact. Confirm below to continue.",
      { type: "clear-cache", label: "Review cache reset" },
    );
  }
  if (
    /(connect|pair|link).*(solvers|desktop|both|bridge)/i.test(m) ||
    (/cst/i.test(m) && /matlab/i.test(m) && /(connect|pair|link)/i.test(m))
  ) {
    return guide(
      "Start the Option A desktop kit on the computer with your licensed applications. Open Connect solvers, enter the code from your terminal and select Pair & connect. Each application reports its own status. No account or AI key is needed.",
      { type: "connect-solvers", label: "Connect solvers" },
    );
  }
  if (/download.*(kit|bridge|zip)/.test(m))
    return guide(
      "The desktop kit includes the MATLAB and CST bridge, starter scripts and models, and a setup guide.",
      { type: "download-kit", label: "Download desktop kit" },
    );
  if (
    preview &&
    [preview.freq, preview.gain, preview.s11, preview.vswr, preview.eff, preview.bw].every(Number.isFinite) &&
    !/(?:create|design a|make a|build a|run |upload|matlab|desktop|cst|sort)/.test(m)
  ) {
    const sim = `${preview.type} at ${preview.freq} GHz`;
    if (/s11|vswr|match|reflection|return loss/.test(m)) {
      const percent = 100 * Math.pow(10, preview.s11 / 10);
      return guide(
        `For your ${sim}, the estimated S11 is ${preview.s11.toFixed(2)} dB. This corresponds to a VSWR of ${preview.vswr.toFixed(2)} and ${percent.toFixed(2)}% reflected power.\n\n${preview.s11 < -15 ? "That’s a good center-frequency match. Check both band edges against −10 dB before changing the feed." : "Adjust feed impedance and placement. Then compare the sweep with your previous design."} Power accepted at the input is not the same as radiated power.`,
        { type: "navigate", tab: "studio", label: "View response" },
      );
    }
    if (/bandwidth|wide.?band/.test(m))
      return guide(
        `The estimated −10 dB bandwidth of your ${sim} is ${(preview.bw * 1000).toFixed(1)} MHz, or ${((100 * preview.bw) / preview.freq).toFixed(1)}%.\n\n${/patch|array/i.test(preview.type) ? "Try a modest increase in substrate thickness under Advanced settings, or a lower-permittivity laminate. Retune the element length if you change material." : "Try a thicker radiating element or a tapered feed for a gentler impedance transition."} Change one parameter at a time. Compare S11 across the whole target band, not just the minimum.`,
      );
    if (/gain|directivity|efficiency/.test(m))
      return guide(
        `Your ${sim} has an estimated peak gain of ${preview.gain.toFixed(2)} dBi at ${(100 * preview.eff).toFixed(1)}% radiation efficiency.\n\nDirectivity describes the concentration of radiation. Gain includes material and conductor losses. Realized gain also includes the mismatch loss at the same frequency and port. To improve gain, test lower-loss materials or a larger effective aperture.`,
      );
  }

  switch (intent.category) {
    case "organize": {
      actions.push(
        { type: "sort-now", label: "Sort my workspace now" },
        { type: "open-organizer", label: "Open AI Organizer", tab: "organizer" },
      );
      const org = organizeWorkspace(ctx);
      const diag = diagnoseWorkspace(ctx);
      const alerts = diag.filter((d) => d.kind !== "good").length;
      return {
        reply: `On it — I'm your full-time Ram Antenna Core AI (always on, zero API keys). ${org.summary}\n\n${diag.length ? `Diagnostics: ${alerts} item(s) need attention, ${diag.length - alerts} ready to run. Recommended next: ${diag[0]?.message || ""}` : "No pending issues — workspace is healthy."}\n\nOpen the AI Organizer board to see every board — it auto-sorts new uploads/syncs for you.`,
        actions,
        chips,
        remember,
        intent,
        confidence: intent.confidence,
      };
    }
    case "design": {
      actions.push({ type: "open-designer", label: "Open Antenna Designer", tab: "designer" });
      const { recommendation } = recommendDesign(messageRaw, 2.4);
      const plan = recommendation.patch
        ? `\n\nDimensions (TLM): W=${recommendation.patch.W.toFixed(1)} mm, L=${recommendation.patch.L.toFixed(1)} mm, εeff=${recommendation.patch.eEff.toFixed(2)}, λg=${recommendation.patch.lambdaG.toFixed(1)} mm.`
        : "";
      return {
        reply: `Suggested starting design:\n\n• Topology: ${recommendation.topology} — ${recommendation.why}\n• Substrate: ${recommendation.substrate}\n• Feed: ${recommendation.feed}\n• Expected: gain ${recommendation.expectedGain}, S11 ${recommendation.expectedS11}, BW ${recommendation.expectedBw}\n• Plan: ${recommendation.plan3d}${plan}\n\n${recommendation.warnings.length ? "⚠ " + recommendation.warnings.join("\n⚠ ") + "\n" : ""}\nReview the starting dimensions in Designer and simulate before exporting.`,
        actions,
        chips,
        remember,
        intent,
        recommendation,
        quickWins: [recommendation.warnings[0], `Substrate: ${recommendation.substrate}`].filter(
          Boolean,
        ) as string[],
        confidence: intent.confidence,
      };
    }
    case "analysis": {
      actions.push({ type: "focus-upload", label: "Upload Antenna File", tab: "analyzer" });
      return {
        reply:
          "Import a Touchstone or CSV sweep to plot its recorded S-parameters. For photos, screenshots, and CAD files, Analyzer shows your reference alongside a model preview. Measurements require solver or test data.",
        actions,
        chips,
        remember,
        intent,
        confidence: intent.confidence,
      };
    }
    case "desktop": {
      actions.push({ type: "download-kit", label: "Download desktop kit" });
      return {
        reply:
          "Ram Antenna connects directly to the MATLAB and CST already installed on your PC. Download the desktop kit from Integrations, run START_HERE on that computer, then open Connect solvers in Studio and enter the pairing code from the terminal. Nothing runs in the cloud — your scripts and solver stay on your machine.",
        actions,
        chips,
        remember,
        intent,
        confidence: intent.confidence,
      };
    }
    case "matlab": {
      actions.push({ type: "connect-bridge", label: "Connect Real MATLAB", tab: "studio" });
      return {
        reply:
          "Start the desktop kit on the computer with MATLAB installed. Choose Connect solvers in Studio, paste the pairing code, then connect MATLAB. Your .m scripts run on that PC and the real MATLAB figure PNGs return into the website live.",
        actions,
        chips,
        remember,
        intent,
        confidence: intent.confidence,
      };
    }
    case "cst": {
      actions.push({ type: "connect-bridge", label: "Connect Real CST Studio", tab: "studio" });
      return {
        reply:
          "In Studio, click Connect solvers. Run the desktop kit on the PC with CST installed. Enter the temporary code and connect CST via its Python library or COM interface. It can build & solve your cross-patch, run your own .cst project, or open the kit's ready .bas macro — the bridge returns the available solver traces.",
        actions,
        chips,
        remember,
        intent,
        confidence: intent.confidence,
      };
    }
    case "code": {
      actions.push({ type: "navigate", tab: "anaconda", label: "Open Python export" });
      return {
        reply:
          "Choose Export in Studio for MATLAB or Python scripts that reproduce the displayed plots. The desktop kit includes a separate starter CST macro.",
        actions,
        chips,
        remember,
        intent,
        confidence: intent.confidence,
      };
    }
    case "greeting": {
      actions.push({ type: "open-organizer", label: "Open AI Organizer", tab: "organizer" });
      return {
        reply:
          "I'm Ram Antenna Core — the full-time built-in AI engine. I: (1) classify, recommend and diagnose antenna types & substrates, (2) sort uploads/projects into the Organizer, (3) operate the website with one-click actions, (4) remember what you use (frequency, type), (5) guide real MATLAB + CST through the desktop bridge, (6) explain every measuring parameter (gain, S11, VSWR, bandwidth, εeff, λG…) and how to connect Gemini. No key is needed for Core. GPT-6.3 Astra Max, GLM, Kimi and Gemini (Google AI Studio) are optional cloud connections.",
        actions,
        chips,
        remember,
        intent,
        confidence: intent.confidence,
      };
    }
    default: {
      const kb = matchKB(message);
      if (kb) {
        actions.push({ type: "navigate", tab: "studio", label: "Open Studio" });
        return { reply: kb, actions, chips, remember, intent, confidence: intent.confidence };
      }
      actions.push({ type: "sort-now", label: "Sort my workspace" });
      return {
        reply: `I'm your full-time Ram Antenna Core AI — always on, zero keys. I can sort your antenna files/projects, explain S11/gain/patterns and every measuring parameter, recommend topology/substrate/feed per goal, guide MATLAB + CST on your own PC, and connect Google Gemini when you want a cloud brain. Try: “design Yagi for high gain at 5.8 GHz”, “explain all measuring parameters”, or “how to connect gemini”.`,
        actions,
        chips,
        remember,
        intent,
        confidence: 0.75,
      };
    }
  }
}
