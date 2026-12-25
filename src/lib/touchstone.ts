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
function summarize(
  points: Sample[],
  ports: number,
  unitLabel: string,
  refZ: number,
): TouchstoneResult | null {
  if (
    points.length < 2 ||
    points.some((p) => !Number.isFinite(p.freq) || p.freq < 0 || !Number.isFinite(p.s11))
  )
    return null;
  points.sort((a, b) => a.freq - b.freq);
  if (points[0].freq === points.at(-1)!.freq) return null;
  let index = 0;
  points.forEach((p, i) => {
    if (p.s11 < points[index].s11) index = i;
  });
  const min = points[index];
  let left = index,
    right = index;
  while (left > 0 && points[left - 1].s11 <= -10) left--;
  while (right < points.length - 1 && points[right + 1].s11 <= -10) right++;
  const edge = (a: Sample, b?: Sample) =>
    b && a.s11 !== b.s11 ? a.freq + ((b.freq - a.freq) * (-10 - a.s11)) / (b.s11 - a.s11) : a.freq;
  const bw =
    min.s11 <= -10 ? edge(points[right], points[right + 1]) - edge(points[left], points[left - 1]) : 0;
  const transmission = points.every((p) => p.s21 !== undefined);
  return {
    ports,
    refZ,
    unitLabel,
    freqsGhz: points.map((p) => p.freq),
    s11Db: points.map((p) => p.s11),
    points,
    s21Db: transmission ? points.map((p) => p.s21!) : null,
    s21Points: transmission ? points.map((p) => ({ freq: p.freq, s21: p.s21! })) : null,
    minS11: min.s11,
    minFreqGhz: min.freq,
    minVsWR: min.vswr,
    bw10DbGhz: round(bw, 8),
    partialBand: bw > 0 && (left === 0 || right === points.length - 1),
  };
}

/** Full-matrix Touchstone network data (S in dB/angle, magnitude/angle or complex form). */
export function parseTouchstone(text: string, fileName = "data.s1p"): TouchstoneResult | null {
  const nums: number[] = [];
  let format = "MA",
    unitLabel = "GHZ",
    ref = 50,
    ports = Number(fileName.match(/\.s([123])p$/i)?.[1] || 1),
    network = true,
    swap = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split("!")[0].trim().toUpperCase();
    if (!line) continue;
    if (line.startsWith("[")) {
      if (line.startsWith("[NUMBER OF PORTS]")) ports = Number(line.split("]")[1]);
      if (line.startsWith("[MATRIX FORMAT]") && !line.includes("FULL")) return null;
      if (line.startsWith("[TWO-PORT DATA ORDER]")) swap = line.includes("12_21");
      if (line.startsWith("[NOISE DATA]") || line === "[END]") break;
      network = line === "[NETWORK DATA]";
      continue;
    }
    if (line.startsWith("#")) {
      const tokens = line.substring(1).trim().split(/\s+/);
      if (tokens.some((t) => ["Y", "Z", "G", "H"].includes(t))) return null;
      for (const [i, t] of tokens.entries()) {
        if (t in units) unitLabel = t;
        if (["MA", "DB", "RI"].includes(t)) format = t;
        if (t === "R") ref = Number(tokens[i + 1]);
      }
      continue;
    }
    if (!network) continue;
    for (const token of line.split(/\s+/)) {
      const n = Number(token.replace("D", "E"));
      if (!Number.isFinite(n)) return null;
      nums.push(n);
    }
  }
  if (![1, 2, 3].includes(ports) || !Number.isFinite(ref) || ref <= 0) return null;
  const stride = 1 + 2 * ports ** 2,
    points: Sample[] = [];
  if (nums.length % stride) return null;
  const dbAt = (i: number) =>
    format === "DB"
      ? nums[i]
      : magnitudeDb(format === "RI" ? Math.hypot(nums[i], nums[i + 1]) : Math.abs(nums[i]));
  for (let i = 0; i + stride <= nums.length; i += stride) {
    const phase = format === "RI" ? (Math.atan2(nums[i + 2], nums[i + 1]) * 180) / Math.PI : nums[i + 2];
    const p = sample(round(nums[i] * units[unitLabel], 10), dbAt(i + 1), phase, ref);
    if (ports > 1) {
      const byRow = ports > 2 || swap;
      p.s21 = round(dbAt(i + (byRow ? 1 + ports * 2 : 3)), 4);
      p.s12 = round(dbAt(i + (byRow ? 3 : 1 + ports * 2)), 4);
      p.s22 = round(dbAt(i + 3 + ports * 2), 4);
    }
    points.push(p);
  }
  return summarize(points, ports, unitLabel, ref);
}

export function parseCsvSweep(text: string): TouchstoneResult | null {
  const points: Sample[] = [];
  let label = "GHZ";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const header = line.match(/\b(?:[mgk]?hz)\b|_(ghz|mhz|khz|hz)/i);
    if (header) label = (header[1] || header[0]).toUpperCase();
    if (!line || /^[#!%]/.test(line)) continue;
    const values = line.replaceAll('"', "").split(/[,;\s]+/);
    const f = Number(values[0]),
      s = Number(values[1]);
    if (!Number.isFinite(f) || !Number.isFinite(s)) continue;
    points.push(sample(round(f * units[label], 10), s));
  }
  if (points.some((p) => p.s11 > 0)) return null;
  return summarize(points, 1, label, 50);
}
