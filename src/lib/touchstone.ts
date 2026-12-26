export interface Sample {
  freq: number;
  s11: number;
  vswr: number;
  s21?: number;
  s12?: number;
  s22?: number;
  real?: number;
  imag?: number;
  phase?: number;
}
export interface TouchstoneResult {
  ports: number;
  unitLabel: string;
  refZ: number;
  freqsGhz: number[];
  s11Db: number[];
  s21Db: number[] | null;
  points: Sample[];
  s21Points: { freq: number; s21: number }[] | null;
  minS11: number;
  minFreqGhz: number;
  minVsWR: number;
  bw10DbGhz: number;
  partialBand: boolean;
}
const units: Record<string, number> = { HZ: 1e-9, KHZ: 1e-6, MHZ: 1e-3, GHZ: 1 };
const round = (x: number, digits = 6) => Number(x.toFixed(digits));
const magnitudeDb = (m: number) => 20 * Math.log10(Math.max(1e-15, m));
function sample(freq: number, s11: number, phase?: number, ref = 50): Sample {
  const mag = 10 ** (s11 / 20);
  const point: Sample = { freq, s11: round(s11, 4), vswr: mag < 1 ? round((1 + mag) / (1 - mag), 4) : 0 };
  if (phase !== undefined) {
    point.phase = phase;
    const a = (phase * Math.PI) / 180,
      r = mag * Math.cos(a),
      i = mag * Math.sin(a),
      d = (1 - r) ** 2 + i * i;
    if (d > 1e-15) {
      point.real = round((ref * (1 - mag * mag)) / d, 3);
      point.imag = round((2 * ref * i) / d, 3);
    }
  }
  return point;
}

/**
 * Pick the frequency-unit multiplier that lands the sweep in a sane GHz
 * window. Used when a file carries no explicit unit (headerless CSVs,
 * Touchstone files without an option line): tries GHz, then MHz, kHz, Hz.
 */
function autoUnit(rawMinPos: number, rawMax: number): { scale: number; label: string } {
  const tries: [number, string][] = [
    [1, "GHZ"],
    [1e-3, "MHZ"],
    [1e-6, "KHZ"],
    [1e-9, "HZ"],
  ];
  for (const [scale, label] of tries) {
    if (rawMax * scale <= 110 && (rawMinPos * scale >= 0.001 || !Number.isFinite(rawMinPos))) {
      return { scale, label };
    }
  }
  return { scale: 1, label: "GHZ" };
}

function summarize(
  points: Sample[],
  ports: number,
  unitLabel: string,
  refZ: number,
): TouchstoneResult | null {
  const usable = points
    .filter((p) => Number.isFinite(p.freq) && p.freq >= 0 && Number.isFinite(p.s11))
    .sort((a, b) => a.freq - b.freq);
  if (usable.length < 2) return null;
  if (usable[0].freq === usable.at(-1)!.freq) return null;
  let index = 0;
  usable.forEach((p, i) => {
    if (p.s11 < usable[index].s11) index = i;
  });
  const min = usable[index];
  // Precise resonant point: parabolic vertex through the deepest sample and
  // its neighbours, so coarse sweeps still report sub-step frequency/S11.
  let minS11 = min.s11,
    minFreq = min.freq;
  if (index > 0 && index < usable.length - 1) {
    const a = usable[index - 1],
      b = min,
      c = usable[index + 1];
    if (a.freq < b.freq && b.freq < c.freq) {
      const f01 = (b.s11 - a.s11) / (b.freq - a.freq),
        f12 = (c.s11 - b.s11) / (c.freq - b.freq),
        f012 = (f12 - f01) / (c.freq - a.freq);
      if (f012 > 1e-12) {
        const xv = (a.freq + b.freq) / 2 - f01 / (2 * f012),
          yv = a.s11 + f01 * (xv - a.freq) + f012 * (xv - a.freq) * (xv - b.freq);
        if (Number.isFinite(xv) && Number.isFinite(yv) && xv >= a.freq && xv <= c.freq && yv < minS11) {
          minS11 = yv;
          minFreq = xv;
        }
      }
    }
  }
  let left = index,
    right = index;
  while (left > 0 && usable[left - 1].s11 <= -10) left--;
  while (right < usable.length - 1 && usable[right + 1].s11 <= -10) right++;
  const edge = (a: Sample, b?: Sample) =>
    b && a.s11 !== b.s11 ? a.freq + ((b.freq - a.freq) * (-10 - a.s11)) / (b.s11 - a.s11) : a.freq;
  const bw =
    minS11 <= -10 ? edge(usable[right], usable[right + 1]) - edge(usable[left], usable[left - 1]) : 0;
  const minMag = 10 ** (minS11 / 20);
  const transmission = usable.every((p) => p.s21 !== undefined);
  return {
    ports,
    refZ,
    unitLabel,
    freqsGhz: usable.map((p) => p.freq),
    s11Db: usable.map((p) => p.s11),
    points: usable,
    s21Db: transmission ? usable.map((p) => p.s21!) : null,
    s21Points: transmission ? usable.map((p) => ({ freq: p.freq, s21: p.s21! })) : null,
    minS11: round(minS11, 4),
    minFreqGhz: round(minFreq, 8),
    minVsWR: minMag < 1 ? round((1 + minMag) / (1 - minMag), 4) : 0,
    bw10DbGhz: round(bw, 8),
    partialBand: bw > 0 && (left === 0 || right === usable.length - 1),
  };
}

/** Full-matrix Touchstone network data (S in dB/angle, magnitude/angle or complex form). */
export function parseTouchstone(text: string, fileName = "data.s1p"): TouchstoneResult | null {
  const nums: number[] = [];
  let format = "MA",
    unitLabel = "GHZ",
    unitSeen = false,
    ref = 50,
    network = true,
    inInfo = false,
    swap = false;
  const extPorts = Number(fileName.match(/\.s(\d+)p$/i)?.[1] || 1);
  let ports = extPorts > 9 ? 1 : extPorts; // ".s11p" is a 1-port S11 export
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split("!")[0].trim().toUpperCase();
    if (!line) continue;
    if (line.startsWith("[")) {
      if (line.startsWith("[NUMBER OF PORTS]")) {
        const n = Number(line.split("]")[1]);
        if (Number.isFinite(n) && n >= 1) ports = n;
      } else if (line.startsWith("[REFERENCE]")) {
        const n = Number(line.split(/\s+/)[1]);
        if (Number.isFinite(n) && n > 0) ref = n;
      } else if (line.startsWith("[MATRIX FORMAT]") && !line.includes("FULL")) return null;
      else if (line.startsWith("[TWO-PORT DATA ORDER]")) swap = line.includes("12_21");
      else if (line.startsWith("[BEGIN INFORMATION]")) inInfo = true;
      else if (line.startsWith("[END INFORMATION]")) inInfo = false;
      else if (line.startsWith("[NOISE DATA]")) network = false;
      else if (line.startsWith("[NETWORK DATA]")) network = true;
      else if (line === "[END]") break;
      // Any other bracket header ([Version], [Reference] in odd spots, ...):
      // leave the current section alone instead of dropping the data after it.
      continue;
    }
    if (inInfo || !network) continue;
    if (line.startsWith("#")) {
      const tokens = line.substring(1).trim().split(/\s+/);
      if (tokens.some((t) => ["Y", "Z", "G", "H"].includes(t))) return null;
      for (const [i, t] of tokens.entries()) {
        if (t in units) {
          unitLabel = t;
          unitSeen = true;
        }
        if (["MA", "DB", "RI"].includes(t)) format = t;
        if (t === "R") ref = Number(tokens[i + 1]);
      }
      continue;
    }
    const tokens = line.split(/\s+/).filter((t) => t !== "");
    const vals: number[] = [];
    let ok = tokens.length > 0;
    for (const token of tokens) {
      const n = Number(token.replace(/D(?=[+-]?\d)/i, "E"));
      if (!Number.isFinite(n)) {
        ok = false;
        break;
      }
      vals.push(n);
    }
    if (ok) nums.push(...vals);
  }
  if (!Number.isInteger(ports) || ports < 1 || ports > 16 || !Number.isFinite(ref) || ref <= 0) return null;
  const stride = 1 + 2 * ports ** 2;
  if (nums.length < stride || nums.length % stride) return null;
  let scale = units[unitLabel];
  if (!unitSeen) {
    let mn = Infinity,
      mx = 0;
    for (let i = 0; i < nums.length; i += stride) {
      if (nums[i] > 0 && nums[i] < mn) mn = nums[i];
      if (nums[i] > mx) mx = nums[i];
    }
    const auto = autoUnit(mn, mx);
    scale = auto.scale;
    unitLabel = auto.label;
  }
  const dbAt = (i: number) =>
    format === "DB"
      ? nums[i]
      : magnitudeDb(format === "RI" ? Math.hypot(nums[i], nums[i + 1]) : Math.abs(nums[i]));
  const points: Sample[] = [];
  for (let i = 0; i + stride <= nums.length; i += stride) {
    const phase = format === "RI" ? (Math.atan2(nums[i + 2], nums[i + 1]) * 180) / Math.PI : nums[i + 2];
    const p = sample(round(nums[i] * scale, 10), dbAt(i + 1), phase, ref);
    if (ports > 1 && ports <= 3) {
      const byRow = ports > 2 || swap;
      p.s21 = round(dbAt(i + (byRow ? 1 + ports * 2 : 3)), 4);
      p.s12 = round(dbAt(i + (byRow ? 3 : 1 + ports * 2)), 4);
      p.s22 = round(dbAt(i + 3 + ports * 2), 4);
    }
    points.push(p);
  }
  return summarize(points, ports, unitLabel, ref);
}

type CsvKind = "db" | "mag" | "rl" | "vswr" | "ri" | "ma" | "auto";

/** Guess the S11 representation of a bare numeric column from its values. */
function autoCsvKind(vals: number[]): Exclude<CsvKind, "auto" | "ri" | "ma"> {
  const finite = vals.filter((v) => Number.isFinite(v));
  if (!finite.length) return "db";
  const mn = Math.min(...finite),
    mx = Math.max(...finite);
  if (mn < 0) return "db"; // negative values can only be dB
  if (mx <= 1.01 || (mn < 1 && mx <= 1.5)) return "mag"; // linear |S11| lives in [0, 1]
  if (mn >= 1) return mx <= 6 ? "vswr" : "rl"; // VSWR is >= 1; bigger positives are return loss in dB
  return "vswr";
}

/**
 * CSV sweep: frequency column plus S11 as dB, linear magnitude, VSWR,
 * return loss, or a real/imag (or magnitude/phase) pair. A header row naming
 * the columns is honoured when present; otherwise the first two columns are
 * frequency + S11 and the unit (GHz/MHz/kHz/Hz) is auto-detected.
 */
export function parseCsvSweep(text: string): TouchstoneResult | null {
  let header: string[] | null = null;
  let headerUnit: string | null = null;
  const rows: number[][] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^[#!%]/.test(line)) continue;
    const cleaned = line.replaceAll('"', "");
    // Semicolon wins over comma: in decimal-comma exports ";" is the delimiter and "," is the decimal point.
    const delim = cleaned.includes(";") ? ";" : cleaned.includes(",") ? "," : cleaned.includes("\t") ? "\t" : null;
    const tokens = (delim ? cleaned.split(delim) : cleaned.split(/\s+/))
      .map((t) => t.trim())
      .filter((t) => t !== "");
    if (!tokens.length) continue;
    if (header === null && !Number.isFinite(Number(tokens[0]))) {
      header = tokens.map((t) => t.toLowerCase());
      const m = line.toLowerCase().match(/(ghz|mhz|khz|hz)/);
      headerUnit = m ? m[1].toUpperCase() : null;
      continue;
    }
    const nums = tokens.map((t) => Number(/^-?\d+,\d+$/.test(t) ? t.replace(",", ".") : t));
    if (!Number.isFinite(nums[0])) continue;
    rows.push(nums);
  }
  if (rows.length < 2) return null;
  const col = (idx: number) => rows.map((r) => r[idx]);
  const maxCols = Math.max(...rows.map((r) => r.length));

  let fIdx = 0,
    sIdx = 1,
    pIdx = -1,
    kind: CsvKind = "auto",
    maDb = false;
  const s11re = /s11|s\(1\s*,\s*1\)/;
  if (header) {
    const fi = header.findIndex((h) => h.includes("freq"));
    if (fi >= 0) fIdx = fi;
    const si = header.findIndex((h) => s11re.test(h));
    if (si >= 0) {
      sIdx = si;
      const tok = header[si];
      if (/return|_rl\b|\(rl\)/.test(tok)) kind = "rl";
      else if (tok.includes("vswr")) kind = "vswr";
      else if (tok.includes("real")) {
        kind = "ri";
        pIdx = header.findIndex((h) => s11re.test(h) && h.includes("imag"));
      } else if (tok.includes("phase")) {
        const mi = header.findIndex((h) => s11re.test(h) && h.includes("mag"));
        if (mi >= 0) {
          kind = "ma";
          maDb = header[mi].includes("db");
          sIdx = mi;
          pIdx = si;
        }
      } else if (tok.includes("mag")) {
        kind = "ma";
        maDb = tok.includes("db");
        pIdx = header.findIndex((h) => s11re.test(h) && h.includes("phase"));
        if (pIdx < 0) kind = "mag";
      } else if (tok.includes("db")) kind = "db";
      // bare "S11" header: kind stays "auto" and is resolved from the values
    } else {
      const rl = header.findIndex((h) => h.includes("return") || /(^|_)rl(_|$)/.test(h));
      const vw = header.findIndex((h) => h.includes("vswr"));
      if (rl >= 0) {
        sIdx = rl;
        kind = "rl";
      } else if (vw >= 0) {
        sIdx = vw;
        kind = "vswr";
      }
    }
  }
  if (!header && maxCols >= 3) {
    // Headerless 3-column exports (e.g. NanoVNA): freq + real/imag or freq + mag/phase.
    const pairs = rows.filter((r) => Number.isFinite(r[1]) && Number.isFinite(r[2]));
    const phaseLike = pairs.some((r) => Math.abs(r[2]) > 2);
    const riLike =
      !phaseLike &&
      pairs.length > 0 &&
      pairs.every((r) => Math.abs(r[1]) <= 1.2 && Math.abs(r[2]) <= 1.2 && Math.hypot(r[1], r[2]) <= 1.05);
    if (riLike) {
      kind = "ri";
      pIdx = 2;
    } else if (phaseLike) {
      kind = "ma";
      maDb = pairs.some((r) => r[1] < 0);
      pIdx = 2;
    }
  }
  if (kind === "auto") kind = autoCsvKind(col(sIdx));
  if ((kind === "ri" || kind === "ma") && pIdx < 0 && maxCols > sIdx + 0) {
    // Partner column missing: fall back to treating S11 itself as magnitude/dB.
    kind = kind === "ri" ? "mag" : maDb ? "db" : "mag";
  }

  const rawFreqs = col(fIdx).filter((v) => Number.isFinite(v));
  if (!rawFreqs.length) return null;
  let scale = headerUnit ? units[headerUnit] : 1;
  let label = headerUnit || "GHZ";
  const rawMax = Math.max(...rawFreqs);
  if (!headerUnit || rawMax * scale > 1e5) {
    const positives = rawFreqs.filter((v) => v > 0);
    const auto = autoUnit(positives.length ? Math.min(...positives) : NaN, rawMax);
    scale = auto.scale;
    label = auto.label;
  }

  const clampDb = (v: number) => Math.max(-100, Math.min(0, v));
  const points: Sample[] = [];
  for (const r of rows) {
    const f = r[fIdx],
      v = r[sIdx];
    if (!Number.isFinite(f) || !Number.isFinite(v)) continue;
    let s11: number;
    let phase: number | undefined;
    switch (kind) {
      case "mag":
        s11 = clampDb(magnitudeDb(Math.max(v, 0)));
        break;
      case "rl":
        s11 = clampDb(-v);
        break;
      case "vswr": {
        const g = (Math.max(v, 1) - 1) / (Math.max(v, 1) + 1);
        s11 = clampDb(magnitudeDb(g));
        break;
      }
      case "ri":
        s11 = clampDb(magnitudeDb(Math.hypot(v, r[pIdx])));
        phase = (Math.atan2(r[pIdx], v) * 180) / Math.PI;
        break;
      case "ma":
        s11 = clampDb(maDb ? v : magnitudeDb(Math.max(v, 0)));
        phase = r[pIdx];
        break;
      default:
        s11 = clampDb(v);
    }
    points.push(sample(round(f * scale, 10), s11, phase));
  }
  return summarize(points, 1, label, 50);
}

export const isTouchstoneFile = (fileName: string) => /\.(s\d+p|touchstone)$/i.test(fileName);

/** Parse either a Touchstone file or a CSV sweep, chosen by extension. */
export function parseSweepFile(text: string, fileName: string): TouchstoneResult | null {
  if (!text) return null;
  return isTouchstoneFile(fileName) ? parseTouchstone(text, fileName) : parseCsvSweep(text);
}
