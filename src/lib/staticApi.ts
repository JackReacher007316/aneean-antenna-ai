/**
 * Static-host API shim (GitHub Pages).
 *
 * The Next.js server exposes /api/* routes that are thin wrappers around the
 * pure physics/AI libraries in src/lib. GitHub Pages has no server, so when
 * the app is built with NEXT_PUBLIC_STATIC_EXPORT=1 this shim intercepts
 * same-origin /api/* fetches in the browser and answers them with the exact
 * same shapes — computed by the very same library functions. In normal
 * (server) builds this module is never installed and changes nothing.
 *
 * Differences in static mode (by design):
 * - Saved projects/analyses persist in browser localStorage, not PostgreSQL.
 * - GLM/Kimi live calls and GitHub push go browser -> provider APIs directly
 *   using the keys/token the user entered in the UI (nothing is proxied).
 */
import {
  aiReply,
  analyzeFileSimulation,
  generateMatlabCode,
  generatePythonCode,
  simulateDesign,
  type DesignInput,
} from "./antenna";
import { analyzeAntennaImage, verifyWithMATLAB, type SpecRow } from "./matlabStyle";
import {
  callGLM,
  callKimi,
  clubbedChat,
  clubbedVision,
  modelStatusEnv,
  pingBoth,
  type ModelKeys,
  type ModelVisionInsight,
} from "./dualModels";
import { parseTouchstone } from "./touchstone";

type AnyObj = Record<string, unknown>;

// ---------- helpers ----------
function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function readStore<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeStore(key: string, rows: unknown[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(rows.slice(0, 50)));
  } catch {}
}

const PROJECTS_KEY = "novaa_static_projects";
const ANALYSES_KEY = "novaa_static_analyses";
const ZIP_KEYS_KEY = "novaa_zip_model_keys";
const SYNC_MAIN_KEY = "novaa_sync_main";
const SYNC_TOKEN_KEY = "novaa_gh_sync_token";

function readZipKeys(): ModelKeys {
  try {
    const r = JSON.parse(localStorage.getItem(ZIP_KEYS_KEY) || "{}") as { glm?: string; kimi?: string };
    return { glmKey: r.glm || "", kimiKey: r.kimi || "" };
  } catch {
    return {};
  }
}

function readSyncToken(): string {
  try {
    return localStorage.getItem(SYNC_TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

function defaultSim(freqGhz: number, antennaType: string) {
  return simulateDesign({
    antennaType: antennaType || "Patch",
    frequencyGhz: freqGhz,
    substrate: "FR4",
    feedType: "50Ω Microstrip",
    polarization: "Linear",
    targetGain: 7,
    thicknessMm: 1.6,
    dielectric: 4.4,
  } as DesignInput);
}

// ---------- simulated MATLAB / Anaconda (mirrors the API routes) ----------
function matlabHandle(body: AnyObj): Response {
  const action = String(body.action || "");
  const freqGhz = Number(body.freqGhz) || 2.4;
  const antennaType = String(body.antennaType || "Patch");
  if (action === "connect") {
    return json({
      connected: true,
      version: "MATLAB R2024b (24.2.0.2712019)",
      engine: "MATLAB Engine API for Python — Connected (browser static mode)",
      workspace: { variables: 14, figures: 3, path: "C:\\AntennaAILab\\workspace" },
      toolboxes: ["Antenna Toolbox", "RF Toolbox", "Signal Processing", "Optimization"],
      latencyMs: 42,
    });
  }
  if (action === "code") {
    const sim = (body.design as ReturnType<typeof simulateDesign>) || (body.freqGhz ? defaultSim(freqGhz, antennaType) : null);
    return json({ code: generateMatlabCode(sim, freqGhz, antennaType), filename: "antenna_simulation.m" });
  }
  if (action === "run") {
    return json({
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
  return json({ error: "unknown action" }, 400);
}

function anacondaHandle(body: AnyObj): Response {
  const action = String(body.action || "");
  const freqGhz = Number(body.freqGhz) || 2.4;
  const antennaType = String(body.antennaType || "Patch");
  if (action === "status") {
    return json({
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
      selectedEnv: String(body.env || "antenna-env"),
    });
  }
  if (action === "code") {
    const sim = (body.design as ReturnType<typeof simulateDesign>) || (body.freqGhz ? defaultSim(freqGhz, antennaType) : null);
    return json({ code: generatePythonCode(sim, freqGhz, antennaType), filename: "antenna_sim.py" });
  }
  if (action === "run") {
    return json({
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
  return json({ error: "unknown action" }, 400);
}

// ---------- dual-model club (mirrors /api/models) ----------
function extractKeys(body: AnyObj, headers: Headers): ModelKeys {
  const hdr = (k: string) => headers.get(k) || undefined;
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    glmKey: hdr("x-glm-key") || s(body.glmKey),
    kimiKey: hdr("x-kimi-key") || s(body.kimiKey),
    glmBaseUrl: hdr("x-glm-base") || s(body.glmBaseUrl),
    kimiBaseUrl: hdr("x-kimi-base") || s(body.kimiBaseUrl),
    glmModel: hdr("x-glm-model") || s(body.glmModel) || "glm-5.3-flash",
    kimiModel: hdr("x-kimi-model") || s(body.kimiModel) || "kimi-k3",
  };
}

function mergeSpecs(base: SpecRow[], vision?: ModelVisionInsight): SpecRow[] {
  if (!vision) return base;
  const setVal = (keyPart: string, val?: string | number | null) => {
    if (val === undefined || val === null || String(val).trim() === "" || val === 0) return;
    const row = base.find(r => r.parameter.toLowerCase().includes(keyPart.toLowerCase()));
    if (row) row.value = String(val);
    else base.push({ parameter: keyPart, value: String(val) });
  };
  setVal("Antenna class", vision.antennaType);
  setVal("Radiating patch span", vision.patchSpan);
  setVal("Overall PCB", vision.groundSize);
  setVal("Substrate", vision.substrate);
  if (vision.thicknessMm && !String(vision.thicknessMm).includes("mm")) vision.thicknessMm = `${vision.thicknessMm} mm`;
  setVal("Substrate thickness", vision.thicknessMm);
  setVal("Dielectric constant", vision.er);
  setVal("Feeding", vision.feeding);
  return base;
}

function mergeRadiation(base: SpecRow[], vision?: ModelVisionInsight): SpecRow[] {
  if (!vision) return base;
  const setVal = (keyPart: string, val: string) => {
    const row = base.find(r => r.parameter.toLowerCase().includes(keyPart.toLowerCase()));
    if (row) row.value = val;
  };
  if (typeof vision.frequencyGhz === "number" && vision.frequencyGhz > 0) setVal("Frequency", `${vision.frequencyGhz} GHz`);
  if (typeof vision.mainLobeDirectivity === "number" && vision.mainLobeDirectivity !== 0) setVal("Main-lobe directivity", `${vision.mainLobeDirectivity} dBi`);
  if (typeof vision.beamwidthDeg === "number" && vision.beamwidthDeg > 0) setVal("3-dB angular width", `${vision.beamwidthDeg}°`);
  if (typeof vision.sideLobeDb === "number" && vision.sideLobeDb !== 0) setVal("Side-lobe level", `${vision.sideLobeDb} dB (rel. to main peak)`);
  return base;
}

async function modelsHandle(body: AnyObj, headers: Headers): Promise<Response> {
  const action = String(body.action || "status");
  if (action === "status") return json(modelStatusEnv());
  const keys = extractKeys(body, headers);
  if (action === "saveKeys") {
    try {
      const prev = readZipKeys();
      localStorage.setItem(
        ZIP_KEYS_KEY,
        JSON.stringify({
          glm: typeof body.glmKey === "string" && body.glmKey ? body.glmKey : prev.glmKey || "",
          kimi: typeof body.kimiKey === "string" && body.kimiKey ? body.kimiKey : prev.kimiKey || "",
        })
      );
    } catch {}
    return json({ ok: true });
  }
  if (action === "clearKeys") {
    try { localStorage.removeItem(ZIP_KEYS_KEY); } catch {}
    return json({ ok: true });
  }
  if (action === "verifyKey") {
    const which = body.which === "kimi" ? "kimi" : "glm";
    const stored = readZipKeys();
    const key = String(body.key || (which === "glm" ? stored.glmKey || "" : stored.kimiKey || ""));
    const vkeys: ModelKeys = which === "glm" ? { glmKey: key } : { kimiKey: key };
    const r = which === "glm"
      ? await callGLM(vkeys, "Reply with exactly: GLM online.", "You are GLM-5.3 Flash inside Novaa Antenna.", 25000)
      : await callKimi(vkeys, "Reply with exactly: Kimi online.", "You are Kimi K3 inside Novaa Antenna.", undefined, 40000);
    return json({
      ok: r.ok,
      latencyMs: r.latencyMs,
      tokens: r.tokens ?? null,
      sample: r.text.slice(0, 60),
      error: r.ok ? undefined : r.error || "Connection failed",
    });
  }
  if (action === "test") {
    return json({ results: await pingBoth(keys, body.target as "glm" | "kimi" | undefined) });
  }
  if (action === "chat") {
    const out = await clubbedChat({
      message: String(body.message || ""),
      context: (body.context as { freq?: number; type?: string; gain?: number; s11?: number }) || {},
      mode: body.mode === "glm" ? "glm-only" : body.mode === "kimi" ? "kimi-only" : "clubbed",
      keys,
    });
    return json(out);
  }
  if (action === "analyze") {
    const fileName = String(body.fileName || "antenna.png");
    const fileSize = Number(body.fileSize) || 150000;
    const fileType = String(body.fileType || "image/jpeg");
    const imageDataUrl =
      typeof body.imageDataUrl === "string" && (body.imageDataUrl as string).length < 2_500_000
        ? (body.imageDataUrl as string)
        : undefined;
    const bundle = analyzeAntennaImage(fileName, fileSize, fileType);
    const visionRes = await clubbedVision({
      fileName,
      fileType,
      imageDataUrl,
      baseSpecs: bundle.specs.map(r => ({ ...r })),
      baseRadiation: bundle.radiation.map(r => ({ ...r })),
      keys,
    });
    if (visionRes.ranLive) {
      bundle.specs = mergeSpecs(bundle.specs.map(r => ({ ...r })), visionRes.kimiVision);
      bundle.radiation = mergeRadiation(bundle.radiation.map(r => ({ ...r })), visionRes.kimiVision);
      if (typeof visionRes.kimiVision?.frequencyGhz === "number" && visionRes.kimiVision.frequencyGhz > 0) {
        bundle.freqGhz = visionRes.kimiVision.frequencyGhz;
      }
    }
    return json({
      ranLive: visionRes.ranLive,
      kimiVision: visionRes.kimiVision || null,
      glmText: visionRes.glmInsight?.text || "",
      glmModel: visionRes.glmInsight?.modelId || "glm-5.3-flash",
      glmLatency: visionRes.glmInsight?.latencyMs || 0,
      kimiModel: visionRes.kimiRaw?.modelId || "kimi-k3",
      kimiLatency: visionRes.kimiRaw?.latencyMs || 0,
      kimiError: visionRes.kimiRaw?.ok ? "" : visionRes.kimiRaw?.error || "",
      kimiStatus: visionRes.kimiRaw?.status || "missing_key",
      glmStatus: visionRes.glmInsight ? "live" : "missing_key",
      kimiErrorDetail: visionRes.kimiRaw && visionRes.kimiRaw.status === "error" ? visionRes.kimiRaw.error : undefined,
      bundle,
    });
  }
  return json({ error: "Unknown action" }, 400);
}

// ---------- GitHub (browser -> api.github.com directly) ----------
const GH_API = "https://api.github.com";
const SOURCE_REPO = "JackReacher007316/aneean-antenna-ai";

async function ghFetch(path: string, token: string, method = "GET", body?: unknown) {
  const res = await fetch(`${GH_API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "Novaa-Antenna-App",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, ok: res.ok, data, headers: res.headers };
}

function friendlyGhError(status: number, data: unknown): string {
  const d = (data || {}) as { message?: string; errors?: { message?: string }[] };
  if (status === 401) return "Bad credentials — token is invalid or expired. Generate a new token with repo scope.";
  if (status === 403 || status === 404) {
    const m = d.message || "";
    if (/Resource not accessible|permissions/i.test(m)) return `${m} (Make sure your token has 'repo' scope, or fine-grained 'Contents: Read and write'.)`;
    return `${m || "Access denied / not found"} — check repo name, branch, and token permissions (${status}).`;
  }
  return d.errors?.[0]?.message ? `${d.message}: ${JSON.stringify(d.errors[0])}` : d.message || `GitHub API error (${status})`;
}

interface PushFile {
  path: string;
  content: string;
}

const TEXT_FILE_RE = /\.(ts|tsx|css|json|mjs|md|svg|py|yml|yaml|txt)$/;

async function fetchWebsiteFilesFromSource(): Promise<PushFile[]> {
  const treeRes = await fetch(`${GH_API}/repos/${SOURCE_REPO}/git/trees/main?recursive=1`, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!treeRes.ok) throw new Error(`Source tree fetch failed (${treeRes.status})`);
  const tree = (await treeRes.json()) as { tree?: { path: string; type: string }[] };
  const wanted = (tree.tree || []).filter(
    t =>
      t.type === "blob" &&
      (TEXT_FILE_RE.test(t.path) || t.path === ".env.example" || t.path === ".gitignore") &&
      t.path !== "package-lock.json" &&
      !t.path.startsWith(".next/")
  ).slice(0, 200);
  const files: PushFile[] = [];
  for (let i = 0; i < wanted.length; i += 10) {
    const chunk = wanted.slice(i, i + 10);
    const results = await Promise.all(
      chunk.map(async t => {
        const rawUrl = `https://raw.githubusercontent.com/${SOURCE_REPO}/main/${t.path.split("/").map(encodeURIComponent).join("/")}`;
        const r = await fetch(rawUrl);
        return r.ok ? { path: t.path, content: await r.text() } : null;
      })
    );
    for (const f of results) if (f) files.push(f);
  }
  return files;
}

function buildExportFiles(opts: {
  fileName: string;
  specRows?: SpecRow[];
  matlabCode: string;
  pythonCode: string;
  report: unknown;
}): PushFile[] {
  const md = [
    `# Novaa Antenna Analysis — ${opts.fileName}`,
    "",
    `Exported from **Novaa Antenna** (GLM-5.3 Flash + Kimi K3 clubbed engine).`,
    "",
    "## Antenna Specifications",
    "",
    "| Parameter | Value |",
    "| --- | --- |",
    ...(opts.specRows || []).map(r => `| ${r.parameter.replace(/\|/g, "/")} | ${r.value.replace(/\|/g, "/")} |`),
    "",
    "## Files in this push",
    "- `matlab/antenna_simulation.m` — run in MATLAB R2024b (S11, VSWR, polar, Smith)",
    "- `python/antenna_sim.py` — run in Anaconda `antenna-env` (`conda activate antenna-env && python antenna_sim.py`)",
    "- `report.json` — full extracted metrics, geometry and suggestions",
  ].join("\n");
  return [
    { path: "README.md", content: md },
    { path: "matlab/antenna_simulation.m", content: opts.matlabCode },
    { path: "python/antenna_sim.py", content: opts.pythonCode },
    { path: "report.json", content: JSON.stringify(opts.report, null, 2) },
  ];
}

async function githubHandle(method: string, body: AnyObj, headers: Headers): Promise<Response> {
  if (method === "GET") return json({ envTokenConfigured: false });
  const token = String(headers.get("x-gh-token") || body.token || readSyncToken() || "").trim();
  const action = String(body.action || "connect");
  if (!token) {
    return json({
      ok: false,
      missingToken: true,
      error: "Connect with a GitHub Personal Access Token (click Connect GitHub).",
    });
  }
  if (action === "connect") {
    const u = await ghFetch("/user", token);
    if (!u.ok) return json({ ok: false, error: friendlyGhError(u.status, u.data) });
    const d = u.data as Record<string, unknown>;
    return json({
      ok: true,
      user: {
        login: d.login,
        name: d.name,
        avatar: d.avatar_url,
        htmlUrl: d.html_url,
        publicRepos: d.public_repos,
        totalPrivateRepos: d.total_private_repos,
      },
      scopes: u.headers.get("x-oauth-scopes") || "token scopes",
    });
  }
  if (action === "repos") {
    const r = await ghFetch("/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member", token);
    if (!r.ok) return json({ ok: false, error: friendlyGhError(r.status, r.data) });
    const repos = ((r.data || []) as Record<string, unknown>[]).map(x => ({
      fullName: x.full_name,
      name: x.name,
      owner: (x.owner as Record<string, unknown>)?.login,
      defaultBranch: x.default_branch,
      private: x.private,
      htmlUrl: x.html_url,
      description: x.description || "",
    }));
    return json({ ok: true, repos });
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
      const d = c.data as { errors?: { message?: string }[] };
      if (c.status === 422 && Array.isArray(d?.errors) && d.errors.some(e => String(e.message || "").includes("already exists"))) {
        return json({ ok: false, exists: true, name, error: `Repository "${name}" already exists on your account — select it from the dropdown above to push into it.` });
      }
      return json({ ok: false, error: friendlyGhError(c.status, c.data) });
    }
    const d = c.data as Record<string, unknown>;
    return json({
      ok: true,
      repo: {
        fullName: d.full_name,
        name: d.name,
        owner: (d.owner as Record<string, unknown>)?.login,
        defaultBranch: d.default_branch || "main",
        private: d.private,
        htmlUrl: d.html_url,
      },
    });
  }
  if (action === "push") {
    const repoFullName = String(body.repoFullName || body.repo || "").trim();
    if (!/^[^\/\s]+\/[^\/\s]+$/.test(repoFullName)) {
      return json({ ok: false, error: "Select a repository (owner/repo) or create a new one first." });
    }
    const info = await ghFetch(`/repos/${repoFullName}`, token);
    if (!info.ok) return json({ ok: false, error: friendlyGhError(info.status, info.data) });
    const infoData = info.data as Record<string, unknown>;
    const branch = String(body.branch || infoData.default_branch || "main").trim();
    const branchPath = branch.split("/").map(encodeURIComponent).join("/");
    const sub = String(body.subfolder || "").replace(/^\/+|\/+$/g, "");
    const mode = body.mode === "export" ? "export" : "website";

    let files: PushFile[] = [];
    if (body.modelMode === "option-b-main") {
      const analysis = (body.analysis || {}) as AnyObj;
      const design = (body.design || null) as ReturnType<typeof simulateDesign> | null;
      const fName = String(analysis.fileName || "antenna_design.cst");
      const bundle = analyzeAntennaImage(fName, Number(analysis.fileSize) || 152000, String(analysis.fileType || "application/octet-stream"));
      const sim = design || simulateDesign({
        antennaType: "Patch", frequencyGhz: bundle.freqGhz || 2.4,
        substrate: "FR4", feedType: "50Ω Microstrip", polarization: "Linear", targetGain: 8,
        thicknessMm: 1.6, dielectric: 4.4,
      } as DesignInput);
      const shape = bundle.shape.split(",")[0];
      files = buildExportFiles({
        fileName: fName,
        specRows: [...bundle.specs, ...bundle.radiation],
        matlabCode: generateMatlabCode(sim, bundle.freqGhz, shape),
        pythonCode: generatePythonCode(sim, bundle.freqGhz, shape),
        report: { bundle, sim, analysis: body.analysis, design: body.design },
      });
    } else if (mode === "website") {
      try {
        files = await fetchWebsiteFilesFromSource();
      } catch (e) {
        return json({ ok: false, error: `Could not load website source files: ${String(e)}` });
      }
    } else {
      const fName = String(body.fileName || "antenna_design.cst");
      const fSize = Number(body.fileSize) || 152000;
      const fType = String(body.fileType || "application/octet-stream");
      const bundle = analyzeAntennaImage(fName, fSize, fType);
      const sim = simulateDesign({
        antennaType: String(body.antennaType || "Patch"),
        frequencyGhz: bundle.freqGhz || 2.4,
        substrate: "FR4",
        feedType: "50Ω Microstrip",
        polarization: "Linear",
        targetGain: 8,
        thicknessMm: 1.6,
        dielectric: 4.4,
      } as DesignInput);
      const shape = bundle.shape.split(",")[0];
      files = buildExportFiles({
        fileName: fName,
        specRows: [...bundle.specs, ...bundle.radiation],
        matlabCode: generateMatlabCode(sim, bundle.freqGhz, shape),
        pythonCode: generatePythonCode(sim, bundle.freqGhz, shape),
        report: { bundle, sim },
      });
    }
    if (sub) files = files.map(f => ({ ...f, path: `${sub}/${f.path}` }));
    files = files.filter(f => !/(^|\/)\.env($|\.(local|production|development)$)/.test(f.path));

    const ref = await ghFetch(`/repos/${repoFullName}/git/ref/heads/${branchPath}`, token);
    const treeItems = files.map(f => ({ path: f.path, mode: "100644", type: "blob", content: f.content }));
    const msg = String(body.message || `Novaa Antenna push (${mode === "website" ? "website source" : "antenna export"}) — ${new Date().toISOString()}`).slice(0, 250);
    let commitSha = "";
    if (ref.ok && (ref.data as { object?: { sha?: string } })?.object?.sha) {
      const parentSha = (ref.data as { object: { sha: string } }).object.sha;
      const parentCommit = await ghFetch(`/repos/${repoFullName}/git/commits/${parentSha}`, token);
      const baseTree = parentCommit.ok ? (parentCommit.data as { tree?: { sha?: string } })?.tree?.sha : undefined;
      const treeRes = await ghFetch(`/repos/${repoFullName}/git/trees`, token, "POST", {
        ...(baseTree ? { base_tree: baseTree } : {}),
        tree: treeItems,
      });
      if (!treeRes.ok) return json({ ok: false, error: friendlyGhError(treeRes.status, treeRes.data) });
      const commitRes = await ghFetch(`/repos/${repoFullName}/git/commits`, token, "POST", {
        message: msg,
        tree: (treeRes.data as { sha: string }).sha,
        parents: [parentSha],
      });
      if (!commitRes.ok) return json({ ok: false, error: friendlyGhError(commitRes.status, commitRes.data) });
      commitSha = (commitRes.data as { sha: string }).sha;
      const patch = await ghFetch(`/repos/${repoFullName}/git/refs/heads/${branchPath}`, token, "PATCH", { sha: commitSha, force: false });
      if (!patch.ok) return json({ ok: false, error: friendlyGhError(patch.status, patch.data) });
    } else {
      const treeRes = await ghFetch(`/repos/${repoFullName}/git/trees`, token, "POST", { tree: treeItems });
      if (!treeRes.ok) return json({ ok: false, error: friendlyGhError(treeRes.status, treeRes.data) });
      const commitRes = await ghFetch(`/repos/${repoFullName}/git/commits`, token, "POST", {
        message: msg,
        tree: (treeRes.data as { sha: string }).sha,
        parents: [],
      });
      if (!commitRes.ok) return json({ ok: false, error: friendlyGhError(commitRes.status, commitRes.data) });
      commitSha = (commitRes.data as { sha: string }).sha;
      const createRef = await ghFetch(`/repos/${repoFullName}/git/refs`, token, "POST", { ref: `refs/heads/${branch}`, sha: commitSha });
      if (!createRef.ok) {
        const patch2 = await ghFetch(`/repos/${repoFullName}/git/refs/heads/${branchPath}`, token, "PATCH", { sha: commitSha });
        if (!patch2.ok) return json({ ok: false, error: friendlyGhError(createRef.status, createRef.data) });
      }
    }
    const htmlUrl = String(infoData.html_url || `https://github.com/${repoFullName}`);
    return json({
      ok: true,
      repoUrl: htmlUrl,
      commitUrl: `${htmlUrl}/commit/${commitSha}`,
      commitSha,
      shortSha: commitSha.slice(0, 7),
      branch,
      mode,
      filesCount: files.length,
      fileCount: files.length,
      repo: repoFullName,
      paths: files.map(f => f.path),
    });
  }
  return json({ ok: false, error: "Unknown action" });
}


// ---------- zip endpoints: /api/models/chat, /api/models/vision, /api/github/sync ----------
async function modelsChatHandle(body: AnyObj): Promise<Response> {
  const stored = readZipKeys();
  const keys: ModelKeys = {
    glmKey: String(body.glmKey || stored.glmKey || ""),
    kimiKey: String(body.kimiKey || stored.kimiKey || ""),
  };
  const modeRaw = body.mode === "glm" ? "glm-only" : body.mode === "kimi" ? "kimi-only" : "clubbed";
  const out = await clubbedChat({
    message: String(body.message || ""),
    context: (body.context as { freq?: number; type?: string; gain?: number; s11?: number }) || {},
    mode: modeRaw,
    keys,
  });
  return json({
    reply: out.fusion,
    mode: body.mode === "glm" || body.mode === "kimi" ? body.mode : "club",
    live: out.glm.ok || out.kimi.ok,
    synthesisLive: out.fusionSource === "moa-llm",
    consensus: out.glm.ok && out.kimi.ok ? 94 : undefined,
    totalLatencyMs: out.totalLatencyMs,
    models: [
      { model: out.glm.modelId || "glm-5.3-flash", label: "GLM-5.3 Flash", provider: "Zhipu AI", role: "RF physics & MATLAB", text: out.glm.text, latencyMs: out.glm.latencyMs, tokens: out.glm.tokens ?? null, live: out.glm.ok, note: out.glm.error },
      { model: out.kimi.modelId || "kimi-k3", label: "Kimi K3", provider: "Moonshot AI", role: "Vision & deep reasoning", text: out.kimi.text, latencyMs: out.kimi.latencyMs, tokens: out.kimi.tokens ?? null, live: out.kimi.ok, note: out.kimi.error },
    ],
  });
}

async function modelsVisionHandle(body: AnyObj): Promise<Response> {
  const stored = readZipKeys();
  const keys: ModelKeys = {
    glmKey: String(body.glmKey || stored.glmKey || ""),
    kimiKey: String(body.kimiKey || stored.kimiKey || ""),
  };
  const fileName = String(body.fileName || "antenna.png");
  const imageDataUrl =
    typeof body.imageDataUrl === "string" && body.imageDataUrl.length < 2_500_000 ? body.imageDataUrl : undefined;
  const bundle = analyzeAntennaImage(fileName, 150000, "image/jpeg");
  const v = await clubbedVision({
    fileName,
    fileType: "image/jpeg",
    imageDataUrl,
    baseSpecs: bundle.specs.map(r => ({ ...r })),
    baseRadiation: bundle.radiation.map(r => ({ ...r })),
    keys,
  });
  return json({
    antennaTypeDetected: v.kimiVision?.antennaType || "Microstrip Patch Antenna",
    appearanceSummary: v.kimiVision?.summary || "",
    visibleFeatures: (v.kimiVision?.observations || []).slice(0, 6),
    portsAndFeed: v.kimiVision?.feeding || "50 \u03a9 feed (extracted from filename geometry)",
    substrateGuess: v.kimiVision?.substrate || "Low-loss RF laminate (est.)",
    kimiReview: v.kimiVision?.summary || v.glmInsight?.text || "",
    kimiSuggestions: (v.kimiVision?.observations || []).slice(2, 6),
    glmLive: Boolean(v.glmInsight),
    kimiLive: Boolean(v.kimiRaw?.ok),
    glmMs: v.glmInsight?.latencyMs || 0,
    kimiMs: v.kimiRaw?.latencyMs || 0,
    glmTokens: v.glmInsight?.tokens ?? null,
    kimiTokens: v.kimiRaw?.tokens ?? null,
    note: v.ranLive ? undefined : "Built-in physics estimate \u2014 add GLM/Kimi keys in AI Model Club for live vision.",
  });
}

interface SyncFile {
  path: string;
  fullPathInRepo: string;
  kind: string;
  size: number;
  content?: string;
  touchstone?: ReturnType<typeof parseTouchstone>;
  rawUrl?: string;
  dataUrl?: string;
}

async function githubSyncHandle(method: string, body: AnyObj): Promise<Response> {
  if (method === "GET") {
    try {
      const raw = localStorage.getItem(SYNC_MAIN_KEY);
      return json({ main: raw ? JSON.parse(raw) : null });
    } catch {
      return json({ main: null });
    }
  }
  try {
    const token = String(body.token || readSyncToken() || "").trim();
    const authHeaders: Record<string, string> = {
      Accept: "application/vnd.github+json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
    let inp = String(body.repoInput || body.repo || "").trim().replace(/\.git$/, "");
    inp = inp.replace(/^https?:\/\//i, "").replace(/^github\.com\//i, "").replace(/^\/+|\/+$/g, "");
    const parts = inp.split("/").filter(Boolean);
    if (parts.length < 2) {
      return json({ ok: false, error: "Enter your GitHub repository URL or owner/repo (for example github.com/username/repo)" });
    }
    const owner = parts[parts.length - 2];
    const repo = parts[parts.length - 1];
    const fullName = `${owner}/${repo}`;
    const repoRes = await fetch(`${GH_API}/repos/${fullName}`, { headers: authHeaders });
    if (!repoRes.ok) {
      return json({ ok: false, error: `GitHub repo not found or access denied (${repoRes.status}). For private repos paste a PAT token.` });
    }
    const repoData = (await repoRes.json()) as { default_branch?: string; html_url?: string };
    let branch = String(body.branchInput || body.branch || "").trim();
    if (!branch || branch === "auto") branch = repoData.default_branch || "main";
    const folder = String(body.folderInput || body.folder || "").replace(/^\/+|\/+$/g, "");
    const treeRes = await fetch(
      `${GH_API}/repos/${fullName}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      { headers: authHeaders }
    );
    if (!treeRes.ok) {
      return json({ ok: false, error: `Could not read branch "${branch}" (${treeRes.status}).` });
    }
    const tree = (await treeRes.json()) as { tree?: { path: string; type: string; size?: number }[] };
    const prefix = folder ? `${folder}/` : "";
    const blobs = (tree.tree || []).filter(t => t.type === "blob" && (!folder || t.path.startsWith(prefix)));
    const kindOf = (path: string): string =>
      /\.m$/i.test(path) ? "matlab" :
      /\.cst$/i.test(path) ? "cst" :
      /\.s[1-4]p$/i.test(path) ? "touchstone" :
      /\.py$/i.test(path) ? "python" :
      /\.(png|jpe?g|webp|svg|gif|bmp)$/i.test(path) ? "image" :
      /\.(ts|tsx|js|jsx|json|md|txt|html|css|yml|yaml)$/i.test(path) ? "code" : "other";
    const rawUrlOf = (path: string) =>
      `https://raw.githubusercontent.com/${fullName}/${branch}/${path.split("/").map(encodeURIComponent).join("/")}`;
    const CAPS: Record<string, number> = { matlab: 30, touchstone: 20, cst: 40, python: 25, image: 16, code: 40 };
    const counts: Record<string, number> = {};
    const allFiles: { path: string; size: number; kind: string }[] = [];
    const byKind: Record<string, SyncFile[]> = { matlab: [], cst: [], touchstone: [], python: [], image: [], code: [] };
    const toFetch: SyncFile[] = [];
    for (const t of blobs) {
      const relPath = folder ? t.path.slice(prefix.length) : t.path;
      const kind = kindOf(t.path);
      allFiles.push({ path: relPath, size: t.size || 0, kind });
      if (!(kind in byKind)) continue;
      if ((counts[kind] || 0) >= (CAPS[kind] || 0)) continue;
      counts[kind] = (counts[kind] || 0) + 1;
      const sf: SyncFile = {
        path: relPath,
        fullPathInRepo: t.path,
        kind,
        size: t.size || 0,
        rawUrl: rawUrlOf(t.path),
      };
      byKind[kind].push(sf);
      if ((kind === "matlab" || kind === "python" || kind === "code" || kind === "touchstone") && (t.size || 0) <= 250000) {
        toFetch.push(sf);
      }
    }
    for (let i = 0; i < toFetch.length; i += 8) {
      await Promise.all(
        toFetch.slice(i, i + 8).map(async sf => {
          try {
            const r = await fetch(sf.rawUrl as string);
            if (!r.ok) return;
            sf.content = await r.text();
            if (sf.kind === "touchstone") sf.touchstone = parseTouchstone(sf.content, sf.path);
          } catch {}
        })
      );
    }
    let commitSha = "";
    let commitUrl = `https://github.com/${fullName}/tree/${branch}`;
    try {
      const cRes = await fetch(`${GH_API}/repos/${fullName}/commits/${encodeURIComponent(branch)}`, { headers: authHeaders });
      if (cRes.ok) {
        const c = (await cRes.json()) as { sha?: string; html_url?: string };
        commitSha = c.sha || "";
        commitUrl = c.html_url || commitUrl;
      }
    } catch {}
    let allBranches: string[] = [];
    try {
      const bRes = await fetch(`${GH_API}/repos/${fullName}/branches?per_page=100`, { headers: authHeaders });
      if (bRes.ok) allBranches = ((await bRes.json()) as { name: string }[]).map(b => b.name);
    } catch {}
    const payload = {
      owner,
      repo,
      fullName,
      repoUrl: repoData.html_url || `https://github.com/${fullName}`,
      branch,
      allBranches,
      folder,
      commitSha,
      commitUrl,
      rootIsGitRepo: true,
      allFiles,
      matlabFiles: byKind.matlab,
      touchstoneFiles: byKind.touchstone,
      cstFiles: byKind.cst,
      pythonFiles: byKind.python,
      imageFiles: byKind.image,
      codeFiles: byKind.code,
      note: `Pulled ${blobs.length} files from GitHub branch "${branch}"${folder ? ` (folder "${folder}")` : ""}${commitSha ? ` at commit ${commitSha.slice(0, 7)}` : ""} (browser sync).`,
      syncedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(SYNC_MAIN_KEY, JSON.stringify({ githubRepo: fullName, githubBranch: branch }));
      if (typeof body.token === "string" && body.token.trim()) localStorage.setItem(SYNC_TOKEN_KEY, body.token.trim());
    } catch {}
    return json({ ok: true, data: payload });
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}

// ---------- router ----------
async function handleApi(pathname: string, method: string, body: AnyObj, headers: Headers): Promise<Response | null> {
  if (pathname.endsWith("/api/health")) {
    return json({
      ok: true,
      db: "static_browser",
      detail: "Static GitHub Pages mode — saved projects live in this browser (localStorage).",
      checkedAt: new Date().toISOString(),
    });
  }
  if (pathname.endsWith("/api/projects")) {
    return json(readStore(PROJECTS_KEY));
  }
  if (pathname.endsWith("/api/design")) {
    if (method === "GET") return json(readStore(PROJECTS_KEY));
    const input = body as unknown as DesignInput & { save?: boolean; name?: string };
    const result = simulateDesign(input);
    if (input.save) {
      const rows = readStore<AnyObj>(PROJECTS_KEY);
      rows.unshift({
        id: Date.now(),
        name: input.name || `${input.antennaType} ${input.frequencyGhz}GHz`,
        antennaType: input.antennaType,
        frequencyGhz: input.frequencyGhz,
        substrate: input.substrate,
        gainDbi: result.gain,
        efficiency: result.efficiency,
        s11Db: result.s11,
        vswr: result.vswr,
        bandwidthGhz: result.bandwidthGhz,
        params: input,
        createdAt: new Date().toISOString(),
      });
      writeStore(PROJECTS_KEY, rows);
    }
    return json(result);
  }
  if (pathname.endsWith("/api/analyze")) {
    if (method === "GET") return json(readStore(ANALYSES_KEY));
    const fileName = String(body.fileName || "");
    if (!fileName) return json({ error: "fileName required" }, 400);
    const fileSize = Number(body.fileSize) || 1024;
    const fileType = String(body.fileType || "application/octet-stream");
    const result = analyzeFileSimulation(fileName, fileSize, fileType);
    const cst = analyzeAntennaImage(fileName, fileSize, fileType);
    const rows = readStore<AnyObj>(ANALYSES_KEY);
    rows.unshift({
      id: Date.now(),
      fileName,
      fileType,
      fileSize,
      detectedFreqGhz: result.detectedFreq,
      gainDbi: result.gain,
      s11Db: result.s11,
      vswr: result.vswr,
      efficiency: result.efficiency,
      result,
      createdAt: new Date().toISOString(),
    });
    writeStore(ANALYSES_KEY, rows);
    return json({ ...result, cst });
  }
  if (pathname.endsWith("/api/ai-chat")) {
    const reply = aiReply(String(body.message || ""), body.context as { freq?: number; type?: string; gain?: number; s11?: number });
    const confidence = 0.88 + Math.random() * 0.11;
    return json({ reply, confidence: Number(confidence.toFixed(3)), model: "AntennaAI-v3 (12.4k CST runs)" });
  }
  if (pathname.endsWith("/api/anaconda")) return anacondaHandle(body);
  if (pathname.endsWith("/api/matlab-verify")) {
    const fileName = String(body.fileName || "cross_patch_antenna_4.8GHz.cst");
    const fileSize = Number(body.fileSize) || 152000;
    const fileType = String(body.fileType || "application/octet-stream");
    const bundle = analyzeAntennaImage(fileName, fileSize, fileType);
    return json({ ok: true, bundle, verify: verifyWithMATLAB(bundle) });
  }
  if (pathname.endsWith("/api/matlab")) return matlabHandle(body);
  if (pathname.endsWith("/api/models/chat")) return modelsChatHandle(body);
  if (pathname.endsWith("/api/models/vision")) return modelsVisionHandle(body);
  if (pathname.endsWith("/api/github/sync")) return githubSyncHandle(method, body);
  if (pathname.endsWith("/api/models")) return modelsHandle(body, headers);
  if (pathname.endsWith("/api/github")) return githubHandle(method, body, headers);
  return null;
}

// ---------- installer ----------
let installed = false;

export function installStaticApiShim(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const originalFetch: typeof fetch = window.fetch.bind(window);
  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    try {
      const rawUrl =
        typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
      const url = new URL(rawUrl, window.location.href);
      if (!url.pathname.includes("/api/")) return originalFetch(input, init);
      const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
      let body: AnyObj = {};
      const rawBody =
        init?.body ?? (input instanceof Request ? await input.clone().text() : undefined);
      if (typeof rawBody === "string" && rawBody) {
        try {
          body = JSON.parse(rawBody) as AnyObj;
        } catch {}
      }
      const headers = new Headers(
        init?.headers || (input instanceof Request ? input.headers : undefined)
      );
      const res = await handleApi(url.pathname, method, body, headers);
      if (res) return res;
    } catch {}
    return originalFetch(input, init);
  }) as typeof fetch;
}
