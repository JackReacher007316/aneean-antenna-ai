import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { buildZip } from "@/lib/zip";
import { buildKitEntries } from "@/lib/kitSource";

export const dynamic = "force-dynamic";

export async function GET() {
  const bridge = await readFile(join(process.cwd(), "public/bridge/novaa_bridge.py"), "utf8");
  const kit = buildZip(buildKitEntries(bridge));
  return new Response(new Uint8Array(kit), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="Novaa_OptionA_Kit.zip"',
      "Cache-Control": "no-store",
    },
  });
}
