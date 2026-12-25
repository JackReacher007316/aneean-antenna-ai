import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { setGhTokenCookie } from "@/lib/github";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code") || "";
  const state = req.nextUrl.searchParams.get("state") || "";
  const store = await cookies();
  const savedState = store.get("gh_oauth_state")?.value;

  if (!code || (savedState && state !== savedState)) {
    return NextResponse.redirect(new URL("/?tab=github&gh=error", req.url));
  }
  try {
    const r = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_id: process.env.GITHUB_CLIENT_ID,
        client_secret: process.env.GITHUB_CLIENT_SECRET,
        code,
      }),
    });
    const data = await r.json();
    if (!data.access_token) throw new Error(data.error_description || "Token exchange failed");
    await setGhTokenCookie(String(data.access_token));
    store.delete("gh_oauth_state");
    return NextResponse.redirect(new URL("/?tab=github&gh=connected", req.url));
  } catch {
    return NextResponse.redirect(new URL("/?tab=github&gh=error", req.url));
  }
}
