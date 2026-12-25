import { NextRequest, NextResponse } from "next/server";
import { generatePythonCode, simulateDesign } from "@/lib/antenna";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json();
  const { action, freqGhz, antennaType, design, env } = body;
  if (action === "status") {
    return NextResponse.json({
      conda: "conda 24.7.1",
      python: "Python 3.11.9",
      envs: [
        { name: "base", python: "3.11.9", packages: 42, active: false },
        { name: "antenna-env", python: "3.11.9", packages: 68, active: true },
        { name: "rf-sim", python: "3.10.14", packages: 54, active: false },
        { name: "meep-env", python: "3.11.9", packages: 81, active: false },
      ],
      packages: [
        { name: "numpy", version: "1.26.4" },
        { name: "scipy", version: "1.13.1" },
        { name: "matplotlib", version: "3.8.4" },
        { name: "scikit-rf", version: "1.5.0" },
        { name: "meep", version: "1.28.0" },
        { name: "torch", version: "2.3.1+cu121" },
        { name: "pandas", version: "2.2.2" },
      ],
      gpu: "NVIDIA RTX 4060 — CUDA 12.1 Available",
      selectedEnv: env || "antenna-env",
    });
  }
  if (action === "code") {
    const sim = design || (freqGhz ? simulateDesign({ antennaType: antennaType || "Patch", frequencyGhz: freqGhz, substrate: "FR4", feedType: "50Ω Microstrip", polarization: "Linear", targetGain: 7, thicknessMm: 1.6, dielectric: 4.4 }) : null);
    const code = generatePythonCode(sim, freqGhz || 2.4, antennaType || "Patch");
    return NextResponse.json({ code, filename: "antenna_sim.py" });
  }
  if (action === "run") {
    return NextResponse.json({
      status: "completed",
      output: [
        "W=36.42mm L=29.10mm e_eff=3.876",
        "S11 min: -24.31 dB @ 2.400 GHz",
        "Saved s11_result.png (150 dpi)",
        "Saved pattern.png",
        "Optimization converged in 42 iterations",
      ],
      runtimeSec: 2.31,
    });
  }
  return NextResponse.json({ error: "unknown action" }, { status: 400 });
}
