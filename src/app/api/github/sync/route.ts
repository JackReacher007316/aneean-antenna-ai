import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { mainProject } from "@/db/schema";
import { eq } from "drizzle-orm";
import { syncOptionBFromGitHub, type OptionBSyncPayload } from "@/lib/gitSync";
import { setGhTokenCookie } from "@/lib/github";

export const dynamic = "force-dynamic";
export const maxDuration = 240;

async function saveMainSummary(p: OptionBSyncPayload) {
  const db = getDb();
  if (!db) return;
  const summaryFiles = {
    allFiles: p.allFiles,
    matlab: p.matlabFiles.map(f => ({ path: f.path, size: f.size, content: f.content })),
    touchstone: p.touchstoneFiles.map(f => ({ path: f.path, touchstone: f.touchstone })),
    cst: p.cstFiles.map(f => ({ path: f.path, size: f.size, rawUrl: f.rawUrl })),
  };
  await db.insert(mainProject).values({
    id: 1, name: "Option B — Main Project",
    githubRepo: p.fullName, githubBranch: p.branch, githubFolder: p.folder,
    commitSha: p.commitSha, commitUrl: p.commitUrl, files: summaryFiles as unknown as Record<string, unknown>,
  }).onConflictDoUpdate({
    target: mainProject.id,
    set: {
      githubRepo: p.fullName, githubBranch: p.branch, githubFolder: p.folder,
      commitSha: p.commitSha, commitUrl: p.commitUrl, files: summaryFiles as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    },
  });
}

export async function GET() {
  try {
    const db = getDb();
    if (!db) return NextResponse.json({ main: null });
    const rows = await db.select().from(mainProject).where(eq(mainProject.id, 1)).limit(1);
    return NextResponse.json({ main: rows[0] || null });
  } catch {
    return NextResponse.json({ main: null });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const store = await cookies();
    const cookieToken = store.get("gh_token")?.value || "";
    const bodyToken = typeof body.token === "string" ? body.token.trim() : "";
    let token = bodyToken || cookieToken || undefined;

    const runWith = (t?: string) => syncOptionBFromGitHub({
      repoInput: String(body.repoInput || body.repo || ""),
      branchInput: String(body.branchInput || body.branch || ""),
      folderInput: String(body.folderInput || body.folder || ""),
      token: t,
    });

    let result: OptionBSyncPayload;
    try {
      result = await runWith(token);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // If a token failed auth (expired PAT etc.), retry unauthenticated in case repo is public
      if (token && /Authentication failed|Invalid username|could not read Username|401|403/i.test(msg)) {
        token = undefined;
        result = await runWith(undefined);
      } else {
        throw e;
      }
    }

    try { await saveMainSummary(result); } catch {}
    if (bodyToken) {
      try { await setGhTokenCookie(bodyToken); } catch {}
    }

    return NextResponse.json({ ok: true, data: result });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 200 });
  }
}
