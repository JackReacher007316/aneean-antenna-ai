import { fieldDb, type FieldProfile } from "./radiation";

export type Palette = "spectrum" | "ember" | "mesh";
export type View = { yaw: number; pitch: number; zoom: number };
export const DEFAULT_VIEW = { yaw: -0.54, pitch: 0.62, zoom: 1 };
const ramps = {
  spectrum: [
    0x381ab0, 0x2444fb, 0x0089fa, 0x00dcf2, 0x00ec92, 0x7fee32, 0xeaea0f, 0xffad10, 0xff4e0b, 0xff261b,
  ],
  ember: [0x382397, 0x7922b1, 0xb71a87, 0xd51e55, 0xf72f21, 0xfe4b0c, 0xff720f, 0xff9621, 0xffc044],
  mesh: [0x43177f, 0x9525a2, 0xad1248, 0xd9261c, 0xf83c0a, 0xff4505, 0xff5303, 0xff7104, 0xff9919],
};
export const gradientOf = (palette: Palette) =>
  ramps[palette].map((c) => `#${c.toString(16).padStart(6, "0")}`).join(",");
const clamp = (n: number) => Math.max(0, Math.min(1, n));
export function colorAt(value: number, palette: Palette): [number, number, number] {
  const ramp = ramps[palette],
    scale = clamp(value) * (ramp.length - 1);
  const i = Math.min(Math.floor(scale), ramp.length - 2),
    d = scale - i;
  const channel = (j: number) => ((ramp[i] >> j) & 255) * (1 - d) + ((ramp[i + 1] >> j) & 255) * d;
  return [channel(16), channel(8), channel(0)];
}

// The color key and the heatmap use the same dBi limits as the mesh.
export function colorFloor(type: string) {
  if (type === "Dipole" || type === "Loop") return -4;
  if (type === "Monopole") return -10;
  return -20;
}

export function project(view: View) {
  const cy = Math.cos(view.yaw),
    sy = Math.sin(view.yaw),
    cp = Math.cos(view.pitch),
    sp = Math.sin(view.pitch);
  return (x: number, y: number, z: number) => {
    const d = x * sy + y * cy;
    return [x * cy - y * sy, d * sp - z * cp, d * cp + z * sp];
  };
}

export function fieldProjection(view: View, p: FieldProfile) {
  const rotate = project(view);
  if (["Monopole", "Dipole", "Loop"].includes(p.type)) return rotate;
  return (x: number, y: number, z: number) => rotate(z, y, -x);
}

interface Vertex {
  x: number;
  y: number;
  d: number;
  u: number;
  v: number;
  r: number;
  g: number;
  b: number;
  light: number;
}

// Barycentric shading with depth testing, so that nulls, folds, and the back
// hemisphere occlude correctly. Mesh lines live in angular space, not screen space.
function triangle(
  a: Vertex,
  b: Vertex,
  c: Vertex,
  image: ImageData,
  zBuffer: Float32Array,
  line: number,
  mesh: boolean,
) {
  const { width: w, height: h, data } = image;
  const dx1 = b.x - a.x,
    dy1 = b.y - a.y,
    dx2 = c.x - a.x,
    dy2 = c.y - a.y;
  const area = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(area) < 1e-6) return;
  const i0 = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x))),
    i1 = Math.min(w - 1, Math.floor(Math.max(a.x, b.x, c.x)));
  const j0 = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y))),
    j1 = Math.min(h - 1, Math.floor(Math.max(a.y, b.y, c.y)));
  if (i0 > i1 || j0 > j1) return;
  const tx = dy2 / area,
    ty = -dx2 / area,
    sx = -dy1 / area,
    sy = dx1 / area;
  const du = b.u - a.u,
    dv = b.v - a.v,
    eu = c.u - a.u,
    ev = c.v - a.v;
  const ru = 1 / (Math.hypot(tx * du + sx * eu, ty * du + sy * eu) + 1e-5);
  const rv = 1 / (Math.hypot(tx * dv + sx * ev, ty * dv + sy * ev) + 1e-5);
  const fu = clamp(ru / line / 3),
    fv = clamp(rv / line / 3);
  const strength = mesh ? 1.4 : 0.98;
  for (let j = j0; j <= j1; j++) {
    let t = (i0 - a.x) * tx + (j - a.y) * ty,
      s = (i0 - a.x) * sx + (j - a.y) * sy;
    for (let i = i0; i <= i1; i++, t += tx, s += sx) {
      const q = 1 - t - s;
      if (t < -0.0001 || s < -0.0001 || q < -0.0001) continue;
      const k = j * w + i,
        z = q * a.d + t * b.d + s * c.d;
      if (z <= zBuffer[k]) continue;
      zBuffer[k] = z;
      const u = a.u + t * du + s * eu,
        v = a.v + t * dv + s * ev;
      const ud = Math.abs(u - Math.round(u)) * ru,
        vd = Math.abs(v - Math.round(v)) * rv;
      const l1 = fu * clamp(0.5 + line * 0.5 * strength - ud),
        l2 = fv * clamp(0.5 + line * 0.5 * strength - vd);
      const grid = Math.max(l1, l2) + 0.28 * Math.min(l1, l2);
      const fade = mesh ? 1 + grid * 0.45 : 1 - grid * 0.45;
      const glow = mesh ? grid * 116 * (0.65 + 0.35 * (q * a.light + t * b.light + s * c.light)) : 0;
      data[k * 4] = (q * a.r + t * b.r + s * c.r) * fade + glow;
      data[k * 4 + 1] = (q * a.g + t * b.g + s * c.g) * fade + glow * 0.67;
      data[k * 4 + 2] = (q * a.b + t * b.b + s * c.b) * fade + glow * 0.28;
      data[k * 4 + 3] = 255;
    }
  }
}

export interface SurfaceBounds {
  x: number;
  y: number;
  scale: number;
  min: number;
  max: number;
}
export function renderSurface(
  ctx: CanvasRenderingContext2D,
  p: FieldProfile,
  view: View,
  palette: Palette,
  dpr: number,
): SurfaceBounds {
  const { width: w, height: h } = ctx.canvas;
  const image = ctx.createImageData(w, h),
    depth = new Float32Array(w * h).fill(-Infinity);
  const gridW = 144,
    gridH = 90,
    stride = gridW + 1;
  const projection = fieldProjection(view, p);
  const points: Vertex[] = [];
  let xmin = Infinity,
    xmax = -Infinity,
    ymin = Infinity,
    ymax = -Infinity;
  const mesh = palette === "mesh";
  const min = colorFloor(p.type);
  const exponent = p.type === "Dipole" || p.type === "Loop" ? 1.75 : p.type === "Array" ? 0.39 : 0.55;
  for (let j = 0; j <= gridH; j++) {
    const theta = (j / gridH) * Math.PI,
      st = Math.sin(theta),
      ct = Math.cos(theta);
    for (let i = 0; i <= gridW; i++) {
      const phi = (i / gridW) * 2 * Math.PI;
      const db = fieldDb(theta, phi, p);
      const radius = Math.max(0.004, Math.pow(10, (exponent * (db - p.gain)) / 20));
      const [x, y, d] = projection(radius * st * Math.cos(phi), radius * st * Math.sin(phi), radius * ct);
      const [r, g, b] = colorAt((db - min) / (p.gain - min), palette);
      points.push({ x, y, d, u: i / 2, v: j / 2, r, g, b, light: 1 });
      xmin = Math.min(xmin, x);
      xmax = Math.max(xmax, x);
      ymin = Math.min(ymin, y);
      ymax = Math.max(ymax, y);
    }
  }
  const scale = view.zoom * Math.min((w * 0.72) / (xmax - xmin), (h * 0.81) / (ymax - ymin));
  const ox = (w - scale * (xmax + xmin)) / 2,
    oy = h * 0.5 - (scale * (ymax + ymin)) / 2;
  for (let j = 0; j <= gridH; j++)
    for (let i = 0; i <= gridW; i++) {
      const v = points[j * stride + i];
      const k = Math.max(1, Math.min(j, gridH - 1)) * stride;
      const right = points[k + ((i + 1) % gridW)],
        left = points[k + ((i + gridW - 1) % gridW)];
      const top = points[k + i - stride],
        bottom = points[k + i + stride];
      const ax = right.x - left.x,
        ay = right.y - left.y,
        az = right.d - left.d;
      const bx = bottom.x - top.x,
        by = bottom.y - top.y,
        bz = bottom.d - top.d;
      const nx = ay * bz - az * by,
        ny = az * bx - ax * bz,
        nz = ax * by - ay * bx;
      const s = (nz < 0 ? -1 : 1) / (Math.hypot(nx, ny, nz) || 1);
      const lambert = clamp((-0.39 * nx - 0.79 * ny + 0.46 * nz) * s);
      const edge = (1 - nz * s) ** 3;
      const shine = clamp((-0.27 * nx - 0.48 * ny + 0.83 * nz) * s) ** 18;
      const light = (mesh ? 0.35 + lambert * 0.38 : 0.74 + lambert * 0.38) + edge * 0.28 + v.d * 0.05;
      v.light = light;
      const spec = 50 * shine + 22 * edge;
      v.r = v.r * light + spec;
      v.g = v.g * light + spec;
      v.b = v.b * light + spec * 0.82;
    }
  for (const v of points) {
    v.x = ox + v.x * scale;
    v.y = oy + v.y * scale;
  }
  for (let j = 0; j < gridH; j++)
    for (let i = 0; i < gridW; i++) {
      const a = i + j * stride;
      triangle(points[a], points[a + 1], points[a + stride], image, depth, dpr * 0.82, mesh);
      triangle(points[a + stride + 1], points[a + stride], points[a + 1], image, depth, dpr * 0.82, mesh);
    }
  ctx.putImageData(image, 0, 0);
  return { x: ox, y: oy, scale, min, max: p.gain };
}
