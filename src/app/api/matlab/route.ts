import { plotScript } from "@/lib/exports";
import { DEFAULT_DESIGN, checkDesign, type Design } from "@/lib/studio";
import { simulateDesign } from "@/lib/antenna";

export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (body?.action === "code") {
    const design: Design = {
      ...DEFAULT_DESIGN,
      antennaType: body.antennaType || DEFAULT_DESIGN.antennaType,
      frequencyGhz: Number(body.freqGhz) || DEFAULT_DESIGN.frequencyGhz,
    };
    const problem = checkDesign(design);
    if (problem) return Response.json({ error: problem }, { status: 400 });
    return Response.json({ filename: "novaa_plots.m", code: plotScript(simulateDesign(design), "matlab") });
  }
  return Response.json({
    connected: false,
    installedOnServer: false,
    real: false,
    message:
      "MATLAB execution requires a paired desktop bridge. Use Connect solvers in Novaa Antenna Studio, then open MATLAB.",
    kit: "/api/download-kit",
  });
}
