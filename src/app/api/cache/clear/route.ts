import { revalidatePath } from "next/cache";

export const dynamic = "force-dynamic";

// Never clear credentials, project rows or storage wholesale. The browser applies
// Clear-Site-Data for the response origin, not for the paired desktop apps.
export function POST(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  const requestType = request.headers.get("x-novaa-cache");
  if (
    (site && site !== "same-origin" && site !== "none") ||
    (requestType !== "reset" && requestType !== "upgrade")
  ) {
    return Response.json({ error: "Start the cache reset from Novaa Antenna." }, { status: 403 });
  }
  // The first load of this release purges old copies on that browser only.
  // A manual reset also invalidates the App Router's data for the next request.
  if (requestType === "reset") revalidatePath("/", "layout");
  return Response.json(
    { ok: true, revalidated: requestType === "reset" },
    {
      headers: { "Cache-Control": "private, no-store, max-age=0", "Clear-Site-Data": '"cache"' },
    },
  );
}
