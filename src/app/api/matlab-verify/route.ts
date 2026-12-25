import { analyzeAntennaImage, verifyWithMATLAB } from "@/lib/matlabStyle";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const fileName = String(b.fileName || "cross_patch_antenna_4.8GHz.cst");
  const fileSize = Number(b.fileSize) || 152000;
  const fileType = String(b.fileType || "application/octet-stream");
  const bundle = analyzeAntennaImage(fileName, fileSize, fileType);
  const verify = verifyWithMATLAB(bundle);
  return Response.json({ ok: true, bundle, verify });
}
export async function GET() {
  const bundle = analyzeAntennaImage("cross_patch_dual_pol_4.8GHz.cst", 152000, "application/octet-stream");
  return Response.json({ ok: true, bundle, verify: verifyWithMATLAB(bundle) });
}
