import { db } from "@/db";
import { analyses } from "@/db/schema";
import { desc } from "drizzle-orm";
import { parseCsvSweep, parseTouchstone } from "@/lib/touchstone";
import { simulateDesign } from "@/lib/antenna";
import { ANTENNAS, checkDesign, DEFAULT_DESIGN, type Design, typeName } from "@/lib/studio";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (typeof body?.fileName !== "string" || !body.fileName.trim())
    return Response.json({ error: "Choose a file to analyze." }, { status: 400 });
  const fileName = body.fileName.slice(0, 500),
    fileType = String(body.fileType || "unknown").slice(0, 100);
  const fileSize = Math.max(0, Math.min(2147483647, Math.floor(Number(body.fileSize) || 0)));
  const data = typeof body.touchstoneText === "string" ? body.touchstoneText : "";
  if (data.length > 8000000) return Response.json({ error: "Use a sweep under 8 MB." }, { status: 413 });
  const network = /\.s[123]p$/i.test(fileName),
    csv = /\.csv$/i.test(fileName);
  const ts = network ? parseTouchstone(data, fileName) : data ? parseCsvSweep(data) : null;
  if (!ts && (network || csv))
    return Response.json(
      {
        error: network
          ? "No valid S-parameter sweep. Use a full-matrix Touchstone file with at least two frequency samples."
          : "Expected frequency and S11 (negative dB) in the first two CSV columns, with at least two rows.",
      },
      { status: 422 },
    );
  const design: Design = checkDesign(body.design) ? { ...DEFAULT_DESIGN } : { ...body.design };
  const hint = fileName.match(/(\d+(?:\.\d+)?)\s*(ghz|mhz)/i);
  const freqHint = hint ? Number(hint[1]) * (hint[2].toLowerCase() === "ghz" ? 1 : 0.001) : null;
  const topology = ANTENNAS.find((x) => fileName.toLowerCase().includes(x.id.toLowerCase()));
  if (topology) design.antennaType = topology.id;
  if (freqHint && freqHint >= 0.1 && freqHint <= 40) design.frequencyGhz = freqHint;
  if (ts && ts.minFreqGhz >= 0.1 && ts.minFreqGhz <= 40) design.frequencyGhz = ts.minFreqGhz;
  design.name = fileName.replace(/\.[^/.]+$/, "").slice(0, 115) || "Uploaded design";
  const model = simulateDesign(design);
  const result = {
    fileName,
    fileType,
    fileSize,
    design,
    typeHint: topology?.name,
    freqHint,
    source: ts ? "sweep" : "reference",
    isImage: fileType.startsWith("image/"),
    isCST: /\.cst$/i.test(fileName),
    antennaType: typeName(design.antennaType),
    detectedFreq: ts?.minFreqGhz ?? design.frequencyGhz,
    s11: ts?.minS11 ?? model.s11,
    vswr: ts?.minVsWR ?? model.vswr,
    bandwidthGhz: ts?.bw10DbGhz ?? model.bandwidthGhz,
    gain: ts ? null : model.gain,
    efficiency: ts ? null : model.efficiency,
    s11Curve: ts?.points ?? model.s11Curve,
    realTouchstone: Boolean(network && ts),
    touchstone: ts,
    model: ts ? null : model,
    geometry: ts ? null : { patchL: model.patch.L, patchW: model.patch.W, erGuess: design.dielectric },
  };
  try {
    const [row] = await db
      .insert(analyses)
      .values({
        fileName,
        fileType,
        fileSize,
        detectedFreqGhz: result.detectedFreq,
        gainDbi: result.gain,
        s11Db: result.s11,
        vswr: result.vswr,
        efficiency: result.efficiency,
        result: {
          design,
          source: result.source,
          bandwidthGhz: result.bandwidthGhz,
          s11Curve: result.s11Curve.slice(0, 10000),
        },
      })
      .returning({ id: analyses.id });
    return Response.json({ ...result, id: row.id });
  } catch {
    return Response.json({
      ...result,
      warning: "Report is available for this session only. The database is unavailable.",
    });
  }
}
export async function GET() {
  try {
    const rows = await db.select().from(analyses).orderBy(desc(analyses.id)).limit(20);
    return Response.json(rows);
  } catch {
    return Response.json([]);
  }
}
