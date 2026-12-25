import { plotScript } from "@/lib/exports";
import { checkDesign, DEFAULT_DESIGN, type Design } from "@/lib/studio";
import { simulateDesign } from "@/lib/antenna";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (body?.action === "code") {
    const input: Design = {
      ...DEFAULT_DESIGN,
      antennaType: body.antennaType || DEFAULT_DESIGN.antennaType,
      frequencyGhz: Number(body.freqGhz) || DEFAULT_DESIGN.frequencyGhz,
    };
    const issue = checkDesign(input);
    if (issue) return Response.json({ error: issue }, { status: 400 });
    return Response.json({ code: plotScript(simulateDesign(input), "python"), filename: "novaa_plots.py" });
  }
  return Response.json({
    status: "local-only",
    message: "Export the script from Novaa Antenna → Integrations → Python & Anaconda and run it on your computer.",
    requires: ["Python 3", "numpy", "matplotlib"],
  });
}
