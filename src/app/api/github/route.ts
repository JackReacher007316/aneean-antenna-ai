import { NextRequest, NextResponse } from "next/server";
import { buildWebsiteFiles, buildExportFiles } from "@/lib/githubPush";
import { simulateDesign, generateMatlabCode, generatePythonCode } from "@/lib/antenna";
import { analyzeAntennaImage } from "@/lib/matlabStyle";

export const dynamic = "force-dynamic";

const GH = "https://api.github.com";

function getToken(req: NextRequest, body?: any): string {
  const cookieToken = (req.headers.get("cookie") || "").match(/(?:^|;\s*)gh_token=([^;]+)/)?.[1];
  let decoded = "";
  try { decoded = cookieToken ? decodeURIComponent(cookieToken) : ""; } catch { decoded = cookieToken || ""; }
  const t = (req.headers.get("x-gh-token") || body?.token || decoded || process.env.GITHUB_TOKEN || "").trim();
  return t;
}

async function ghFetch(path: string, token: string, method = "GET", body?: unknown) {
  const res = await fetch(`${GH}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "Novaa-Antenna-App",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(45000),
  });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, ok: res.ok, data, headers: res.headers };
}

function friendlyGhError(status: number, data: any) {
  if (status === 401) return "Bad credentials — token is invalid or expired. Generate a new token with repo scope.";
  if (status === 403 || status === 404) {
    const m = data?.message || "";
    if (/Resource not accessible|permissions/i.test(m)) return `${m} (Make sure your token has 'repo' scope, or fine-grained 'Contents: Read and write'.)`;
    return `${m || "Access denied / not found"} — check repo name, branch, and token permissions (${status}).`;
  }
  return data?.errors?.[0]?.message ? `${data.message}: ${JSON.stringify(data.errors[0])}` : (data?.message || `GitHub API error (${status})`);
}

export async function GET() {
  return NextResponse.json({ envTokenConfigured: Boolean(process.env.GITHUB_TOKEN) });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body.action || "connect");
    const token = getToken(req, body);

    if (!token) {
      return NextResponse.json({
        ok: false, missingToken: true,
        error: "Connect with a GitHub Personal Access Token (click Connect GitHub) or set GITHUB_TOKEN in .env.",
      }, { status: 200 });
    }

    if (action === "connect") {
      const u = await ghFetch("/user", token);
      if (!u.ok) return NextResponse.json({ ok: false, error: friendlyGhError(u.status, u.data) });
      const scopes = u.headers.get("x-oauth-scopes") || "token scopes";
      return NextResponse.json({
        ok: true,
        user: { login: u.data.login, name: u.data.name, avatar: u.data.avatar_url, htmlUrl: u.data.html_url, publicRepos: u.data.public_repos, totalPrivateRepos: u.data.total_private_repos },
        scopes,
      });
    }

    if (action === "repos") {
      const r = await ghFetch("/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member", token);
      if (!r.ok) return NextResponse.json({ ok: false, error: friendlyGhError(r.status, r.data) });
      const repos = (Array.isArray(r.data) ? r.data : []).map((x: any) => ({
        fullName: x.full_name, name: x.name, owner: x.owner?.login, defaultBranch: x.default_branch,
        private: x.private, htmlUrl: x.html_url, description: x.description || "",
      }));
      return NextResponse.json({ ok: true, repos });
    }

    if (action === "createRepo") {
      const name = String(body.name || "novaa-antenna").replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 80);
      const c = await ghFetch("/user/repos", token, "POST", {
        name,
        description: String(body.description || "Novaa Antenna — GLM-5.3 Flash + Kimi K3 antenna studio"),
        private: Boolean(body.privateRepo),
        auto_init: true,
      });
      if (!c.ok) {
        // If repo already exists and owner provided, still return that info so they can select it
        if (c.status === 422 && Array.isArray(c.data?.errors) && c.data.errors.some((e: any) => String(e.message || "").includes("already exists"))) {
          return NextResponse.json({ ok: false, exists: true, name, error: `Repository "${name}" already exists on your account — select it from the dropdown above to push into it.` });
        }
        return NextResponse.json({ ok: false, error: friendlyGhError(c.status, c.data) });
      }
      return NextResponse.json({
        ok: true,
        repo: { fullName: c.data.full_name, name: c.data.name, owner: c.data.owner?.login, defaultBranch: c.data.default_branch || "main", private: c.data.private, htmlUrl: c.data.html_url },
      });
    }

    if (action === "push") {
      const repoFullName = String(body.repoFullName || body.repo || "").trim();
      if (!/^[^\/\s]+\/[^\/\s]+$/.test(repoFullName)) {
        return NextResponse.json({ ok: false, error: "Select a repository (owner/repo) or create a new one first." });
      }
      const info = await ghFetch(`/repos/${repoFullName}`, token);
      if (!info.ok) return NextResponse.json({ ok: false, error: friendlyGhError(info.status, info.data) });

      const branch = String(body.branch || info.data.default_branch || "main").trim();
      const branchPath = branch.split("/").map(encodeURIComponent).join("/");
      const sub = String(body.subfolder || "").replace(/^\/+|\/+$/g, "");

      let files: { path: string; content: string }[] = [];
      const mode = body.mode === "export" ? "export" : "website";
      if (body.modelMode === "option-b-main") {
        // OptionB Main Studio push-back: export current analysis/design bundle
        const analysis = body.analysis || {};
        const design = body.design || null;
        const fName = String(analysis.fileName || "antenna_design.cst");
        const bundle = analyzeAntennaImage(fName, Number(analysis.fileSize) || 152000, String(analysis.fileType || "application/octet-stream"));
        const sim = design || simulateDesign({
          antennaType: "Patch", frequencyGhz: bundle.freqGhz || 2.4,
          substrate: "FR4", feedType: "50Ω Microstrip", polarization: "Linear", targetGain: 8,
          thicknessMm: 1.6, dielectric: 4.4,
        });
        const shape = bundle.shape.split(",")[0];
        files = buildExportFiles({
          fileName: fName,
          fileType: String(analysis.fileType || "application/octet-stream"),
          specRows: [...bundle.specs, ...bundle.radiation],
          matlabCode: generateMatlabCode(sim, bundle.freqGhz, shape),
          pythonCode: generatePythonCode(sim, bundle.freqGhz, shape),
          report: { bundle, sim, analysis, design },
        });
      } else if (mode === "website") {
        files = buildWebsiteFiles(process.cwd(), info.data.name || "novaa-antenna");
      } else {
        const fName = String(body.fileName || "antenna_design.cst");
        const fSize = Number(body.fileSize) || 152000;
        const fType = String(body.fileType || "application/octet-stream");
        const bundle = analyzeAntennaImage(fName, fSize, fType);
        const sim = simulateDesign({
          antennaType: body.antennaType || "Patch", frequencyGhz: bundle.freqGhz || 2.4,
          substrate: "FR4", feedType: "50Ω Microstrip", polarization: "Linear", targetGain: 8,
          thicknessMm: 1.6, dielectric: 4.4,
        });
        const mCode = generateMatlabCode(sim, bundle.freqGhz, bundle.shape.split(",")[0]);
        const pCode = generatePythonCode(sim, bundle.freqGhz, bundle.shape.split(",")[0]);
        const specRows = [...bundle.specs, ...bundle.radiation];
        files = buildExportFiles({ fileName: fName, fileType: fType, specRows, matlabCode: mCode, pythonCode: pCode, report: { bundle, sim } });
      }

      if (sub) {
        files = files.map(f => ({ ...f, path: `${sub}/${f.path}` }));
      }
      // Never push dotenv files (except .env.example)
      files = files.filter(f => !/(^|\/)\.env($|\.(local|production|development)$)/.test(f.path));

      // Read current branch ref
      const ref = await ghFetch(`/repos/${repoFullName}/git/ref/heads/${branchPath}`, token);
      const treeItems = files.map(f => ({ path: f.path, mode: "100644", type: "blob", content: f.content }));
      const msg = String(body.message || `Novaa Antenna push (${mode === "website" ? "website source" : "antenna export"}) — ${new Date().toISOString()}`).slice(0, 250);

      let commitSha = "";
      if (ref.ok && ref.data?.object?.sha) {
        const parentSha = ref.data.object.sha;
        const parentCommit = await ghFetch(`/repos/${repoFullName}/git/commits/${parentSha}`, token);
        const baseTree = parentCommit.ok ? parentCommit.data?.tree?.sha : undefined;
        const treeRes = await ghFetch(`/repos/${repoFullName}/git/trees`, token, "POST", {
          ...(baseTree ? { base_tree: baseTree } : {}),
          tree: treeItems,
        });
        if (!treeRes.ok) return NextResponse.json({ ok: false, error: friendlyGhError(treeRes.status, treeRes.data) });
        const commitRes = await ghFetch(`/repos/${repoFullName}/git/commits`, token, "POST", {
          message: msg, tree: treeRes.data.sha, parents: [parentSha],
        });
        if (!commitRes.ok) return NextResponse.json({ ok: false, error: friendlyGhError(commitRes.status, commitRes.data) });
        commitSha = commitRes.data.sha;
        const patch = await ghFetch(`/repos/${repoFullName}/git/refs/heads/${branchPath}`, token, "PATCH", { sha: commitSha, force: false });
        if (!patch.ok) return NextResponse.json({ ok: false, error: friendlyGhError(patch.status, patch.data) });
      } else {
        // Branch does not exist — create initial commit + branch ref
        const treeRes = await ghFetch(`/repos/${repoFullName}/git/trees`, token, "POST", { tree: treeItems });
        if (!treeRes.ok) return NextResponse.json({ ok: false, error: friendlyGhError(treeRes.status, treeRes.data) });
        const commitRes = await ghFetch(`/repos/${repoFullName}/git/commits`, token, "POST", { message: msg, tree: treeRes.data.sha, parents: [] });
        if (!commitRes.ok) return NextResponse.json({ ok: false, error: friendlyGhError(commitRes.status, commitRes.data) });
        commitSha = commitRes.data.sha;
        const createRef = await ghFetch(`/repos/${repoFullName}/git/refs`, token, "POST", { ref: `refs/heads/${branch}`, sha: commitSha });
        if (!createRef.ok) {
          // Branch may have been created concurrently — try patching it
          const patch2 = await ghFetch(`/repos/${repoFullName}/git/refs/heads/${branchPath}`, token, "PATCH", { sha: commitSha });
          if (!patch2.ok) return NextResponse.json({ ok: false, error: friendlyGhError(createRef.status, createRef.data) });
        }
      }

      const htmlUrl = info.data.html_url || `https://github.com/${repoFullName}`;
      return NextResponse.json({
        ok: true,
        repoUrl: htmlUrl,
        commitUrl: `${htmlUrl}/commit/${commitSha}`,
        commitSha, shortSha: commitSha.slice(0, 7),
        branch, mode, filesCount: files.length, fileCount: files.length, repo: repoFullName,
        paths: files.map(f => f.path),
      });
    }

    return NextResponse.json({ ok: false, error: "Unknown action" });
  } catch (e) {
    return NextResponse.json({ ok: false, error: `Server error: ${String(e)}` }, { status: 500 });
  }
}
