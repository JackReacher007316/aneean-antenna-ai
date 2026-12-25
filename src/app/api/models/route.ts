import { NextRequest, NextResponse } from "next/server";
import { modelStatusEnv, clubbedChat, clubbedVision, pingBoth, callGLM, callKimi, type ModelKeys, type ModelVisionInsight } from "@/lib/dualModels";
import { saveKeyCookies, clearKeyCookies } from "@/lib/models";
import { analyzeAntennaImage } from "@/lib/matlabStyle";

export const dynamic = "force-dynamic";

function extractKeys(body: any, req: NextRequest): ModelKeys {
  const hdr = (k: string) => req.headers.get(k) || undefined;
  return {
    glmKey: hdr("x-glm-key") || body.glmKey || "",
    kimiKey: hdr("x-kimi-key") || body.kimiKey || "",
    glmBaseUrl: hdr("x-glm-base") || body.glmBaseUrl || "",
    kimiBaseUrl: hdr("x-kimi-base") || body.kimiBaseUrl || "",
    glmModel: hdr("x-glm-model") || body.glmModel || "glm-5.3-flash",
    kimiModel: hdr("x-kimi-model") || body.kimiModel || "kimi-k3",
  };
}

function mergeSpecs(base: { parameter: string; value: string }[], vision?: ModelVisionInsight) {
  if (!vision) return base;
  const setVal = (keyPart: string, val?: string | number | null) => {
    if (val === undefined || val === null || String(val).trim() === "" || val === 0) return;
    const row = base.find(r => r.parameter.toLowerCase().includes(keyPart.toLowerCase()));
    if (row) row.value = String(val);
    else base.push({ parameter: keyPart, value: String(val) });
  };
  setVal("Antenna class", vision.antennaType);
  setVal("Radiating patch span", vision.patchSpan);
  setVal("Overall PCB", vision.groundSize);
  setVal("Substrate", vision.substrate);
  if (vision.thicknessMm && !String(vision.thicknessMm).includes("mm")) vision.thicknessMm = `${vision.thicknessMm} mm`;
  setVal("Substrate thickness", vision.thicknessMm);
  setVal("Dielectric constant", vision.er);
  setVal("Feeding", vision.feeding);
  return base;
}

function mergeRadiation(base: { parameter: string; value: string }[], vision?: ModelVisionInsight) {
  if (!vision) return base;
  const setVal = (keyPart: string, val: string) => {
    const row = base.find(r => r.parameter.toLowerCase().includes(keyPart.toLowerCase()));
    if (row) row.value = val;
  };
  if (typeof vision.frequencyGhz === "number" && vision.frequencyGhz > 0) setVal("Frequency", `${vision.frequencyGhz} GHz`);
  if (typeof vision.mainLobeDirectivity === "number" && vision.mainLobeDirectivity !== 0) setVal("Main-lobe directivity", `${vision.mainLobeDirectivity} dBi`);
  if (typeof vision.beamwidthDeg === "number" && vision.beamwidthDeg > 0) setVal("3-dB angular width", `${vision.beamwidthDeg}°`);
  if (typeof vision.sideLobeDb === "number" && vision.sideLobeDb !== 0) setVal("Side-lobe level", `${vision.sideLobeDb} dB (rel. to main peak)`);
  return base;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body.action || "status");
    if (action === "status") {
      return NextResponse.json(modelStatusEnv());
    }
    const keys = extractKeys(body, req);

    // Dual Models panel (zip) protocol — keys in httpOnly cookies via lib/models
    if (action === "saveKeys") {
      await saveKeyCookies(String(body.glmKey || ""), String(body.kimiKey || ""), String(body.openrouterKey || ""));
      return NextResponse.json({ ok: true });
    }
    if (action === "clearKeys") {
      await clearKeyCookies();
      return NextResponse.json({ ok: true });
    }
    if (action === "verifyKey") {
      const which = body.which === "kimi" ? "kimi" : "glm";
      const key = String(body.key || "");
      const vkeys: ModelKeys = which === "glm" ? { glmKey: key } : { kimiKey: key };
      const r = which === "glm"
        ? await callGLM(vkeys, "Reply with exactly: GLM online.", "You are GLM-5.3 Flash inside Novaa Antenna.", 25000)
        : await callKimi(vkeys, "Reply with exactly: Kimi online.", "You are Kimi K3 inside Novaa Antenna.", undefined, 40000);
      return NextResponse.json({
        ok: r.ok,
        latencyMs: r.latencyMs,
        tokens: r.tokens ?? null,
        sample: r.text.slice(0, 60),
        error: r.ok ? undefined : (r.error || "Connection failed"),
      });
    }

    if (action === "test") {
      const results = await pingBoth(keys, body.target);
      return NextResponse.json({ results });
    }

    if (action === "chat") {
      const out = await clubbedChat({
        message: String(body.message || ""),
        context: body.context || {},
        mode: body.mode || "clubbed",
        keys,
      });
      return NextResponse.json(out);
    }

    if (action === "analyze") {
      const fileName = String(body.fileName || "antenna.png");
      const fileSize = Number(body.fileSize) || 150000;
      const fileType = String(body.fileType || "image/jpeg");
      const imageDataUrl = typeof body.imageDataUrl === "string" && body.imageDataUrl.length < 2_500_000 ? body.imageDataUrl : undefined;
      const bundle = analyzeAntennaImage(fileName, fileSize, fileType);
      const visionRes = await clubbedVision({
        fileName, fileType, imageDataUrl,
        baseSpecs: bundle.specs.map(r => ({ ...r })),
        baseRadiation: bundle.radiation.map(r => ({ ...r })),
        keys,
      });
      if (visionRes.ranLive) {
        const mergedSpecs = mergeSpecs(bundle.specs.map(r => ({ ...r })), visionRes.kimiVision);
        const mergedRad = mergeRadiation(bundle.radiation.map(r => ({ ...r })), visionRes.kimiVision);
        bundle.specs = mergedSpecs;
        bundle.radiation = mergedRad;
        if (typeof visionRes.kimiVision?.frequencyGhz === "number" && visionRes.kimiVision.frequencyGhz > 0) {
          bundle.freqGhz = visionRes.kimiVision.frequencyGhz;
        }
      }
      return NextResponse.json({
        ranLive: visionRes.ranLive,
        kimiVision: visionRes.kimiVision || null,
        glmText: visionRes.glmInsight?.text || "",
        glmModel: visionRes.glmInsight?.modelId || "glm-5.3-flash",
        glmLatency: visionRes.glmInsight?.latencyMs || 0,
        kimiModel: visionRes.kimiRaw?.modelId || "kimi-k3",
        kimiLatency: visionRes.kimiRaw?.latencyMs || 0,
        kimiError: visionRes.kimiRaw?.ok ? "" : (visionRes.kimiRaw?.error || ""),
        kimiStatus: visionRes.kimiRaw?.status || "missing_key",
        glmStatus: visionRes.glmInsight ? "live" : "missing_key",
        kimiErrorDetail: visionRes.kimiRaw && visionRes.kimiRaw.status === "error" ? visionRes.kimiRaw.error : undefined,
        bundle,
      });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
