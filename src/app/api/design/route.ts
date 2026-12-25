import { db } from "@/db";
import { projects } from "@/db/schema";
import { simulateDesign, type DesignInput } from "@/lib/antenna";
import { checkDesign } from "@/lib/studio";

export { GET } from "../projects/route";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as (DesignInput & { save?: boolean }) | null;
  if (!body || typeof body !== "object") return Response.json({ error: "Missing design." }, { status: 400 });
  const {
    antennaType,
    frequencyGhz,
    substrate,
    feedType,
    polarization,
    targetGain,
    thicknessMm,
    dielectric,
  } = body;
  const name =
    String(body.name || "")
      .trim()
      .slice(0, 120) || `${antennaType} ${frequencyGhz} GHz`;
  const input = {
    name,
    antennaType,
    frequencyGhz,
    substrate,
    feedType,
    polarization,
    targetGain,
    thicknessMm,
    dielectric,
  };
  const error = checkDesign(input);
  if (error) return Response.json({ error }, { status: 400 });
  const result = simulateDesign(input);
  if (body.save !== true) return Response.json(result);
  try {
    const [saved] = await db
      .insert(projects)
      .values({
        name,
        antennaType,
        frequencyGhz,
        substrate,
        gainDbi: result.gain,
        efficiency: result.efficiency,
        s11Db: result.s11,
        vswr: result.vswr,
        bandwidthGhz: result.bandwidthGhz,
        params: input,
      })
      .returning();
    return Response.json({ ...result, saved });
  } catch {
    return Response.json(
      { error: "The project could not be saved. Your settings are still in the studio. Try again." },
      { status: 503 },
    );
  }
}
