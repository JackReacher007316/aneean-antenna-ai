import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const clientId = process.env.GITHUB_CLIENT_ID || "";
  const secret = process.env.GITHUB_CLIENT_SECRET || "";
  if (!clientId || !secret) {
    return NextResponse.redirect(new URL("/?tab=github&gh=need_pat", req.url));
  }
  const origin = process.env.NEXT_PUBLIC_SITE_URL || req.nextUrl.origin;
  const redirectUri = `${origin}/api/github/callback`;
  const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", "repo");
  url.searchParams.set("state", state);

  const res = NextResponse.redirect(url.toString());
  res.cookies.set("gh_oauth_state", state, { httpOnly: true, path: "/", maxAge: 600, sameSite: "lax" });
  return res;
}
