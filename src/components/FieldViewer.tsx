"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import {
  Box,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
  Download,
  Pause,
  Rotate3d,
  Layers3,
  Check,
} from "lucide-react";
import {
  colorAt,
  colorFloor,
  DEFAULT_VIEW,
  gradientOf,
  project,
  renderSurface,
  type Palette,
  type View,
} from "@/lib/fieldRenderer";
import { fieldDb, fieldCut, radians, type FieldProfile } from "@/lib/radiation";
import { db, ghz, type Results } from "@/lib/studio";
import { DropMenu, PanelHeading, saveCanvas, Segment } from "./ui";

const modes = [
  ["surface", "3D View"],
  ["polar", "Polar"],
  ["map", "Heatmap"],
] as const;
type Display = (typeof modes)[number][0];
const palettes: [Palette, string][] = [
  ["spectrum", "Spectrum"],
  ["ember", "Thermal"],
  ["mesh", "Wire glow"],
];
const circle = 2 * Math.PI;
const mono = '"Geist Mono Variable", monospace';
const sans = '"Geist Variable", system-ui, sans-serif';
const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

function drawLegend(ctx: CanvasRenderingContext2D, w: number, h: number, palette: Palette, p: FieldProfile) {
  const max = p.gain,
    min = colorFloor(p.type);
  const height = Math.min(h * 0.61, 240),
    y = (h - height) * 0.45;
  const x = w - (w < 510 ? 52 : 74);
  const gradient = ctx.createLinearGradient(x, y + height, x, y);
  gradientOf(palette)
    .split(",")
    .forEach((color, i, colors) => gradient.addColorStop(i / (colors.length - 1), color));
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.roundRect(x, y, w < 510 ? 6 : 8, height, 3);
  ctx.fill();
  ctx.fillStyle = "#d0d1d4";
  ctx.font = `500 ${w < 510 ? 10 : 12}px ${sans}`;
  ctx.textAlign = "left";
  ctx.fillText("dBi", x - 1, y - 13);
  ctx.font = `${w < 510 ? 9.5 : 11.5}px ${mono}`;
  ctx.fillStyle = "#b6b9c1";
  const gap = max - min > 20 ? 5 : max - min > 8 ? 3 : 1;
  const ticks = [max];
  for (let tick = Math.floor((max - 0.66 * gap) / gap) * gap; tick > min + 0.4 * gap; tick -= gap)
    ticks.push(tick);
  ticks.push(min);
  for (const dbi of ticks) {
    ctx.fillText(
      db(dbi, dbi === max ? 1 : 0),
      x + (w < 510 ? 10 : 16),
      y + ((max - dbi) / (max - min)) * height + 3.5,
    );
  }
}

function axesWidget(ctx: CanvasRenderingContext2D, view: View, h: number, small: boolean) {
  ctx.save();
  ctx.translate(small ? 35 : 54, h - (small ? 31 : 46));
  const p = project(view),
    r = small ? 16 : 24;
  ctx.font = `600 ${small ? 9 : 11}px ${mono}`;
  ctx.textAlign = "center";
  for (const [axis, label, color] of [
    [p(-1, 0, 0), "X", "#ff6362"],
    [p(0, 1, 0), "Y", "#50db8d"],
    [p(0, 0, 1), "Z", "#5ba9ff"],
  ] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(axis[0] * r, axis[1] * r);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(axis[0] * r, axis[1] * r, 2.1, 0, circle);
    ctx.fill();
    ctx.fillText(label, axis[0] * (r + 11), axis[1] * (r + 11) + 3);
  }
  ctx.fillStyle = "#f2f3f5";
  ctx.beginPath();
  ctx.arc(0, 0, 2.9, 0, circle);
  ctx.fill();
  ctx.restore();
}

function drawSpace(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  x: number,
  y: number,
  scale: number,
  view: View,
) {
  const p = project(view);
  const vignette = ctx.createRadialGradient(w * 0.48, h * 0.53, 0, w * 0.48, h * 0.53, w * 0.72);
  vignette.addColorStop(0, "#1c2025");
  vignette.addColorStop(0.68, "#111317");
  vignette.addColorStop(1, "#101114");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
  // The XY plane stays aligned with the virtual camera. Fade grid lines at its edges.
  const pitch = view.pitch;
  const step = clamp(scale * 0.14, 23, 55);
  const lineColor = ctx.createLinearGradient(0, 0, 0, h);
  lineColor.addColorStop(0, "rgba(132,149,166,0)");
  lineColor.addColorStop(0.32, "rgba(132,149,166,.08)");
  lineColor.addColorStop(0.76, "rgba(132,149,166,.19)");
  lineColor.addColorStop(1, "rgba(132,149,166,.09)");
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 0.78;
  const edge = Math.ceil((w / step) * 1.65);
  const projectToFloor = (i: number, j: number) => {
    const point = p(i * step, j * step, 0);
    const factor = 1 / Math.max(0.2, 1 - point[2] * 0.00043);
    return [x + point[0] * factor, y + point[1] * factor];
  };
  if (Math.abs(pitch) > 0.08) {
    ctx.beginPath();
    for (let k = -edge; k <= edge; k++) {
      for (const s of [0, 1]) {
        const a = projectToFloor(s ? k : -edge, s ? -edge : k),
          b = projectToFloor(s ? k : edge, s ? edge : k);
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
      }
    }
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = "rgba(171,181,192,.23)";
  ctx.lineWidth = 0.8;
  for (const f of [0.55, 1.08]) {
    ctx.beginPath();
    ctx.ellipse(0, 0, f * scale, Math.max(1, f * scale * Math.abs(Math.sin(pitch))), 0, 0, circle);
    ctx.stroke();
  }
  ctx.setLineDash([4, 5]);
  ctx.strokeStyle = "rgba(184,196,212,.32)";
  for (const [a, b, c] of [
    [0, 0, 1],
    [0, 1, 0],
    [1, 0, 0],
  ]) {
    const [u, v] = p(a, b, c);
    ctx.beginPath();
    ctx.moveTo(-u * scale * 1.5, -v * scale * 1.5);
    ctx.lineTo(u * scale * 1.5, v * scale * 1.5);
    ctx.stroke();
  }
  ctx.restore();
  const fade = ctx.createLinearGradient(0, 0, 0, h);
  fade.addColorStop(0, "#141518");
  fade.addColorStop(0.2, "rgba(20,21,24,0)");
  fade.addColorStop(0.87, "rgba(20,21,24,0)");
  fade.addColorStop(1, "rgba(20,21,24,.44)");
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, w, h);
  const sides = ctx.createLinearGradient(0, 0, w, 0);
  sides.addColorStop(0, "rgba(18,19,23,.4)");
  sides.addColorStop(0.15, "rgba(18,19,23,0)");
  sides.addColorStop(0.84, "rgba(18,19,23,0)");
  sides.addColorStop(0.96, "rgba(18,19,23,.72)");
  ctx.fillStyle = sides;
  ctx.fillRect(0, 0, w, h);
}

function drawPolar(ctx: CanvasRenderingContext2D, w: number, h: number, p: FieldProfile) {
  ctx.save();
  const r = Math.min(w * 0.36, h * 0.4),
    cx = w > 540 ? w * 0.43 : w * 0.5,
    cy = h * 0.49;
  ctx.translate(cx, cy);
  ctx.font = `11px ${mono}`;
  ctx.textAlign = "center";
  for (let i = 1; i <= 5; i++) {
    ctx.strokeStyle = i === 5 ? "#5c6066" : "#33373f";
    ctx.beginPath();
    ctx.arc(0, 0, (r * i) / 5, 0, circle);
    ctx.stroke();
  }
  for (let a = 0; a < 360; a += 30) {
    const x = Math.sin(a * radians),
      y = -Math.cos(a * radians);
    ctx.strokeStyle = "#30343a";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(r * x, r * y);
    ctx.stroke();
    ctx.fillStyle = "#abafb7";
    ctx.fillText(`${a}°`, (r + 19) * x, (r + 17) * y + 4);
  }
  for (const [plane, color] of [
    [0, "#ff763b"],
    [90, "#6baeff"],
  ] as const) {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.fillStyle = color + "16";
    for (const pt of fieldCut(p, plane)) {
      const radius = r * clamp(1 + (pt.db - p.gain) / 25, 0, 1);
      ctx.lineTo(radius * Math.sin(pt.angle * radians), -radius * Math.cos(pt.angle * radians));
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = "#ceced2";
  ctx.textAlign = "left";
  ctx.font = `10px ${mono}`;
  for (let i = 1; i <= 4; i++) ctx.fillText(`${-25 + i * 5}`, 4, (-r * i) / 5 + 3);
  ctx.restore();
  ctx.font = `500 12px ${sans}`;
  ctx.textAlign = "left";
  const x = w > 540 ? w * 0.78 : 18,
    y = w > 540 ? h * 0.35 : 24;
  for (const [i, t] of ["φ = 0°", "φ = 90°", "Relative dB"].entries()) {
    ctx.fillStyle = i === 0 ? "#ff763b" : i === 1 ? "#6baeff" : "#a1a4ac";
    ctx.fillText(t, x, y + 22 * i);
  }
}

function drawMap(ctx: CanvasRenderingContext2D, w: number, h: number, p: FieldProfile, palette: Palette) {
  ctx.save();
  const x = 48,
    y = 18,
    mw = w - x - (w > 510 ? 116 : 70),
    mh = h - y - 54;
  const off = document.createElement("canvas");
  off.width = 361;
  off.height = 181;
  const g = off.getContext("2d")!,
    im = g.createImageData(off.width, off.height);
  for (let j = 0; j <= 180; j++)
    for (let i = 0; i <= 360; i++) {
      const a = fieldDb(j * radians, i * radians, p);
      const floor = colorFloor(p.type);
      const rgb = colorAt((a - floor) / (p.gain - floor), palette);
      im.data.set([...rgb, 255], (j * 361 + i) * 4);
    }
  g.putImageData(im, 0, 0);
  ctx.drawImage(off, x, y, mw, mh);
  ctx.font = `11px ${mono}`;
  ctx.fillStyle = "#bbbcc2";
  ctx.strokeStyle = "rgba(255,255,255,.14)";
  for (let i = 0; i < 5; i++) {
    ctx.textAlign = "center";
    ctx.fillText(`${i * 90}°`, x + (i * mw) / 4, y + mh + 18);
    ctx.textAlign = "right";
    ctx.fillText(`${i * 45}°`, x - 8, y + (i * mh) / 4 + 3);
    ctx.beginPath();
    ctx.moveTo(x + (i * mw) / 4, y);
    ctx.lineTo(x + (i * mw) / 4, y + mh);
    ctx.moveTo(x, y + (i * mh) / 4);
    ctx.lineTo(x + mw, y + (i * mh) / 4);
    ctx.stroke();
  }
  ctx.textAlign = "center";
  ctx.fillText("Azimuth (φ)  /  Elevation (θ)", x + mw / 2, y + mh + 41);
  ctx.restore();
}

function FieldCanvas({
  profile,
  mode,
  palette,
  canvasId,
  expanded,
}: {
  profile: FieldProfile;
  mode: Display;
  palette: Palette;
  canvasId: string;
  expanded: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLCanvasElement | null>(null);
  const camera = useRef<View>({
    ...DEFAULT_VIEW,
    pitch: profile.type === "Dipole" || profile.type === "Loop" ? 0.45 : DEFAULT_VIEW.pitch,
  });
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);
  const frame = useRef(0);
  const [spin, setSpin] = useState(false);
  const [dragging, setDragging] = useState(false);
  const painting = useCallback(
    (fast = false) => {
      const canvas = ref.current;
      if (!canvas) return;
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (w <= 0 || h <= 0) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const dpi = Math.min(2.5, Math.max(2, window.devicePixelRatio));
      if (canvas.width !== Math.round(w * dpi) || canvas.height !== Math.round(h * dpi)) {
        canvas.width = Math.round(w * dpi);
        canvas.height = Math.round(h * dpi);
      }
      ctx.setTransform(dpi, 0, 0, dpi, 0, 0);
      const view = camera.current;
      ctx.fillStyle = "#141518";
      ctx.fillRect(0, 0, w, h);
      if (mode === "surface") {
        const surface = (layer.current ||= document.createElement("canvas"));
        const ratio = fast ? Math.min(1.2, 900 / w) : Math.min(dpi, 2400 / w);
        const sw = w * (w < 500 ? 0.87 : 0.94),
          sh = h * (w < 475 ? 0.9 : 1);
        surface.width = Math.round(sw * ratio);
        surface.height = Math.round(sh * ratio);
        const g = surface.getContext("2d")!;
        const bounds = renderSurface(g, profile, view, palette, ratio);
        const offsetX = (w - sw) * 0.23,
          offsetY = (h - sh) * 0.27;
        drawSpace(
          ctx,
          w,
          h,
          bounds.x / ratio + offsetX,
          bounds.y / ratio + offsetY,
          bounds.scale / ratio,
          view,
        );
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = fast ? "low" : "high";
        ctx.drawImage(surface, offsetX, offsetY, sw, sh);
        axesWidget(ctx, view, h, w < 500);
      } else if (mode === "polar") drawPolar(ctx, w, h, profile);
      else drawMap(ctx, w, h, profile, palette);
      if (mode !== "polar") drawLegend(ctx, w, h, palette, profile);
    },
    [mode, palette, profile],
  );
  const update = useCallback(
    (fast = false) => {
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => painting(fast));
    },
    [painting],
  );
  const zoom = useCallback(
    (delta: number) => {
      camera.current.zoom = clamp(camera.current.zoom + delta, 0.45, 2.6);
      update();
    },
    [update],
  );
  const reset = () => {
    camera.current = {
      ...DEFAULT_VIEW,
      pitch: profile.type === "Dipole" || profile.type === "Loop" ? 0.45 : DEFAULT_VIEW.pitch,
    };
    setSpin(false);
    update();
  };
  useEffect(() => {
    const el = ref.current!;
    const resize = new ResizeObserver(() => update());
    resize.observe(el);
    update();
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoom(event.deltaY < 0 ? 0.1 : -0.1);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      cancelAnimationFrame(frame.current);
      resize.disconnect();
      el.removeEventListener("wheel", wheel);
    };
  }, [update, zoom, expanded]);
  useEffect(() => {
    if (!spin || mode !== "surface") {
      update();
      return;
    }
    let last = performance.now(),
      animation = 0;
    const tick = (t: number) => {
      if (t - last > 30) {
        camera.current.yaw += Math.min(100, t - last) * 0.0005;
        painting(true);
        last = t;
      }
      animation = requestAnimationFrame(tick);
    };
    animation = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animation);
  }, [spin, mode, painting, update]);
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    if (mode !== "surface" || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    setSpin(false);
    setDragging(true);
  };
  const adjust = (dx: number, dy: number, fast = false) => {
    const cam = camera.current;
    cam.yaw += dx;
    cam.pitch = clamp(cam.pitch + dy, -1.45, 1.45);
    update(fast);
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drag.current || e.pointerId !== drag.current.id) return;
    adjust((drag.current.x - e.clientX) * 0.009, (e.clientY - drag.current.y) * 0.009, true);
    drag.current.x = e.clientX;
    drag.current.y = e.clientY;
  };
  const up = () => {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    update();
  };
  return (
    <div className={`field-stage ${mode}`}>
      <canvas
        id={canvasId}
        ref={ref}
        tabIndex={mode === "surface" ? 0 : -1}
        aria-label={
          mode === "surface"
            ? "3D radiation pattern. Drag or use arrow keys to rotate, plus and minus to zoom."
            : mode === "polar"
              ? "Polar radiation cuts at 0 and 90 degrees"
              : "Gain versus azimuth and elevation"
        }
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onLostPointerCapture={up}
        onDoubleClick={reset}
        onKeyDown={(e) => {
          if (mode !== "surface") return;
          const key = e.key;
          if (key.startsWith("Arrow")) {
            e.preventDefault();
            adjust(
              key === "ArrowLeft" ? 0.12 : key === "ArrowRight" ? -0.12 : 0,
              key === "ArrowUp" ? -0.1 : key === "ArrowDown" ? 0.1 : 0,
            );
          }
          if (key === "=" || key === "+") zoom(0.15);
          if (key === "-") zoom(-0.15);
          if (key === "Home") reset();
        }}
        style={{ cursor: mode !== "surface" ? "default" : dragging ? "grabbing" : "grab" }}
      />
      {mode === "surface" && (
        <div className="view-tools" aria-label="Camera controls">
          <button
            type="button"
            aria-pressed={spin}
            onClick={() => setSpin(!spin)}
            title={spin ? "Pause rotation" : "Auto-rotate"}
            aria-label={spin ? "Pause rotation" : "Auto-rotate"}
          >
            {spin ? <Pause /> : <Rotate3d />}
          </button>
          <span />
          <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => zoom(-0.15)}>
            <Minus />
          </button>
          <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => zoom(0.15)}>
            <Plus />
          </button>
          <span />
          <button type="button" aria-label="Reset camera" title="Reset camera" onClick={reset}>
            <RotateCcw />
          </button>
        </div>
      )}
    </div>
  );
}

export function FieldViewer({
  result,
  id = "radiation-view",
  metrics = true,
  initialMode = "surface",
}: {
  result: Results;
  id?: string;
  metrics?: boolean;
  initialMode?: Display;
}) {
  const [mode, setMode] = useState<Display>(initialMode);
  const [palette, setPalette] = useState<Palette>("spectrum");
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [expanded]);
  return (
    <section
      className={`panel field-panel${expanded ? " is-expanded" : ""}`}
      aria-label="Radiation pattern viewer"
    >
      <PanelHeading
        title="Radiation Pattern"
        icon={Box}
        info={
          <>
            <p>
              Estimated gain around your antenna at {ghz(result.resonantFreq)} GHz. Warmer colors indicate
              higher gain. Surface radius uses a compressed field scale to reveal side lobes.
            </p>
            <p>
              Drag to rotate, use + and − to zoom, or double-click to reset. Polar shows two cuts relative to
              peak gain. Heatmap shows the full angular sweep.
            </p>
            <p>For solver data, use a MATLAB or CST connection in Integrations.</p>
          </>
        }
      >
        <div className="panel-actions">
          <Segment items={modes} value={mode} onChange={setMode} label="Pattern display" />
          <div className="actions-divider" />
          <DropMenu label="Pattern settings" kind="icon-btn field-layers" trigger={<Layers3 size={18} />}>
            <div className="drop-label">Color scale</div>
            {palettes.map(([key, name]) => (
              <button key={key} onClick={() => setPalette(key)}>
                <span
                  className="swatch"
                  style={{ background: `linear-gradient(90deg,${gradientOf(key)})` }}
                />
                {name}
                {palette === key && <Check size={15} className="trailing" />}
              </button>
            ))}
            <hr />
            <button
              onClick={() =>
                saveCanvas(
                  document.getElementById(id) as HTMLCanvasElement,
                  `Novaa Antenna-${mode}-${result.resonantFreq}GHz.png`,
                )
              }
            >
              <Download />
              Export PNG
            </button>
          </DropMenu>
          <button
            className="icon-btn"
            type="button"
            onClick={() => setExpanded(!expanded)}
            title={expanded ? "Exit fullscreen" : "Fullscreen"}
            aria-label={expanded ? "Close fullscreen" : "Expand pattern"}
          >
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
      </PanelHeading>
      <FieldCanvas
        key={`${result.profile.type}-${result.resonantFreq}`}
        profile={result.profile}
        mode={mode}
        palette={palette}
        canvasId={id}
        expanded={expanded}
      />
      {metrics && (
        <div className="field-metrics">
          {[
            ["Peak gain", result.gain.toFixed(2), "dBi"],
            ["Minimum S11", db(result.s11, 1), "dB"],
            ["VSWR", result.vswr.toFixed(2), ""],
            ["Efficiency", (result.efficiency * 100).toFixed(1), "%"],
          ].map(([l, n, u]) => (
            <div className="field-metric" key={l}>
              <p>{l}</p>
              <div>
                {n}
                {u && <span>{u}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
