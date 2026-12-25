// Real Touchstone v1/v2 (.s1p, .s2p) parser — computes genuine S11 / VSWR curves from solver or VNA data.

export interface TouchstoneResult {
  ports: number;
  unitLabel: string;
  refZ: number;
  freqsGhz: number[];
  s11Db: number[];
  s21Db: number[] | null;
  points: { freq: number; s11: number; vswr: number }[];
  s21Points: { freq: number; s21: number }[] | null;
  minS11: number;
  minFreqGhz: number;
  minVsWR: number;
  bw10DbGhz: number;
}

function pairToDb(a: number, b: number, format: string) {
  if (format === "DB") return a;
  if (format === "MA") return 20 * Math.log10(Math.max(a, 1e-15));
  const mag = Math.sqrt(a * a + b * b);
  return 20 * Math.log10(Math.max(mag, 1e-15));
}

export function parseTouchstone(text: string, fileName = "data.s1p"): TouchstoneResult | null {
  const lines = text.split(/\r?\n/);
  let mult = 1e-9; // Hz -> GHz factor
  let multLabel = "Hz";
  let format = "MA";
  let refZ = 50;
  const nums: number[] = [];
  let inNetwork = true;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("!")) continue;
    if (line.startsWith("[")) {
      const tag = line.toUpperCase();
      if (tag.includes("NETWORK DATA")) inNetwork = true;
      else if (tag.includes("NOISE DATA") || tag.includes("REFERENCE") || tag.includes("END")) inNetwork = false;
      continue;
    }
    if (line.startsWith("#")) {
      inNetwork = true;
      const parts = line.toLowerCase().split(/\s+/);
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (p === "hz") { mult = 1e-9; multLabel = "Hz"; }
        else if (p === "khz") { mult = 1e-6; multLabel = "kHz"; }
        else if (p === "mhz") { mult = 1e-3; multLabel = "MHz"; }
        else if (p === "ghz") { mult = 1; multLabel = "GHz"; }
        else if (p === "ri" || p === "ma" || p === "db") format = p.toUpperCase();
        else if (p === "r" && parts[i + 1] && !isNaN(Number(parts[i + 1]))) refZ = Number(parts[i + 1]);
      }
      continue;
    }
    if (!inNetwork) continue;
    for (const tok of line.split(/\s+/)) {
      const v = Number(tok);
      if (!isNaN(v) && tok !== "") nums.push(v);
    }
  }

  if (nums.length < 2) return null;
  const lower = fileName.toLowerCase();
  const ports = lower.endsWith(".s2p") ? 2 : lower.endsWith(".s3p") ? 3 : 1;
  const pairsPerFreq = ports * ports;
  const stride = 1 + pairsPerFreq * 2;

  const freqsGhz: number[] = [];
  const s11Db: number[] = [];
  const s21DbArr: number[] = [];
  const points: { freq: number; s11: number; vswr: number }[] = [];
  const s21Points: { freq: number; s21: number }[] = [];

  for (let i = 0; i + stride <= nums.length; i += stride) {
    const fGhz = nums[i] * mult;
    const a11 = nums[i + 1], b11 = nums[i + 2];
    const s11 = Math.max(-60, Math.min(10, pairToDb(a11, b11, format)));
    const mag = Math.min(0.999999, format === "RI" ? Math.hypot(a11, b11) : format === "MA" ? Math.abs(a11) : Math.pow(10, s11 / 20));
    const vswr = Math.min(50, (1 + mag) / (1 - mag));
    freqsGhz.push(Number(fGhz.toFixed(5)));
    s11Db.push(Number(s11.toFixed(2)));
    points.push({ freq: Number(fGhz.toFixed(5)), s11: Number(s11.toFixed(2)), vswr: Number(vswr.toFixed(3)) });
    if (ports >= 2) {
      // Touchstone data order is S11 S21 S12 S22
      const s21 = Math.max(-60, Math.min(10, pairToDb(nums[i + 3], nums[i + 4], format)));
      s21DbArr.push(Number(s21.toFixed(2)));
      s21Points.push({ freq: Number(fGhz.toFixed(5)), s21: Number(s21.toFixed(2)) });
    }
  }

  if (freqsGhz.length < 2) return null;

  let minS11 = s11Db[0], minIdx = 0;
  s11Db.forEach((v, idx) => { if (v < minS11) { minS11 = v; minIdx = idx; } });
  let left = minIdx, right = minIdx;
  while (left > 0 && s11Db[left] <= -10) left--;
  while (right < s11Db.length - 1 && s11Db[right] <= -10) right++;
  const bw10 = s11Db[minIdx] < -10 ? Math.max(0, freqsGhz[right] - freqsGhz[left]) : 0;
  const g = Math.pow(10, minS11 / 20);
  const minVsWR = (1 + g) / (1 - g || 0.01);

  return {
    ports, unitLabel: multLabel, refZ,
    freqsGhz, s11Db, s21Db: ports >= 2 ? s21DbArr : null,
    points,
    s21Points: ports >= 2 ? s21Points : null,
    minS11: Number(minS11.toFixed(2)),
    minFreqGhz: Number(freqsGhz[minIdx].toFixed(4)),
    minVsWR: Number(Math.min(100, minVsWR).toFixed(3)),
    bw10DbGhz: Number(bw10.toFixed(4)),
  };
}
