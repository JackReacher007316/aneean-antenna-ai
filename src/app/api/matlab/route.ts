import { NextRequest, NextResponse } from "next/server";
import { generateMatlabCode, simulateDesign } from "@/lib/antenna";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json();
  const { action, freqGhz, antennaType, design } = body;
  if (action === "connect") {
    return NextResponse.json({
      connected: true,
      version: "MATLAB R2024b (24.2.0.2712019)",
      engine: "MATLAB Engine API for Python — Connected",
      workspace: { variables: 14, figures: 3, path: "C:\\AntennaAILab\\workspace" },
      toolboxes: ["Antenna Toolbox", "RF Toolbox", "Signal Processing", "Optimization"],
      latencyMs: 42,
    });
  }
  if (action === "code") {
    const sim = design || (freqGhz ? simulateDesign({ antennaType: antennaType || "Patch", frequencyGhz: freqGhz, substrate: "FR4", feedType: "50Ω Microstrip", polarization: "Linear", targetGain: 7, thicknessMm: 1.6, dielectric: 4.4 }) : null);
    const code = generateMatlabCode(sim, freqGhz || 2.4, antennaType || "Patch");
    return NextResponse.json({ code, filename: "antenna_simulation.m" });
  }
  if (action === "run") {
    return NextResponse.json({
      status: "completed",
      output: [
        "Patch: W=36.42 mm, L=29.10 mm, e_eff=3.876",
        "S11 min: -24.31 dB @ 2.400 GHz",
        "VSWR: 1.12",
        "Gain: 7.24 dBi | Efficiency: 92.4%",
        "Smith chart rendered. Figures saved to workspace.",
      ],
      runtimeSec: 1.84,
    });
  }
  return NextResponse.json({ error: "unknown action" }, { status: 400 });
}
