import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import os from "os";
import { promisify } from "util";
import { parseTouchstone, type TouchstoneResult } from "./touchstone";

const execFileAsync = promisify(execFile);

export interface SyncedFile {
  path: string;        // relative to option-b root
  fullPathInRepo: string; // path from repo root
  kind: "matlab" | "cst" | "touchstone" | "python" | "image" | "code" | "other";
  size: number;
  content?: string;    // text content for scripts/code
  touchstone?: TouchstoneResult | null;
  rawUrl?: string;     // raw.githubusercontent.com URL
  dataUrl?: string;    // small images only
}

export interface OptionBSyncPayload {
  owner: string;
  repo: string;
  fullName: string;
  repoUrl: string;
  branch: string;
  allBranches: string[];
  folder: string;      // relative folder inside repo (e.g. "option-b" or "")
  commitSha: string;
  commitUrl: string;
  rootIsGitRepo: boolean;
  allFiles: { path: string; size: number; kind: string }[];
  matlabFiles: SyncedFile[];
  touchstoneFiles: SyncedFile[];
  cstFiles: SyncedFile[];
  pythonFiles: SyncedFile[];
  imageFiles: SyncedFile[];
  codeFiles: SyncedFile[];
  note: string;
  syncedAt: string;
}

export function parseRepoInput(input: string): { owner: string; repo: string; branchHint?: string } {
  let s = (input || "").trim();
  if (!s) throw new Error("Enter your GitHub repository URL or owner/repo (for example github.com/username/repo)");
  s = s.replace(/\.git$/i, "");

  let branchHint: string | undefined;
  const sshMatch = s.match(/^git@github\.com:([^/]+)\/(.+)$/i);
  const httpMatch = s.match(/github\.com\/([^/]+)\/([^/?#\s]+)(?:\/tree\/([^\s]+))?/i);
  if (sshMatch) {
    return { owner: sshMatch[1], repo: sshMatch[2].replace(/\/.*$/, "") };
  }
  if (httpMatch) {
    branchHint = httpMatch[3] ? httpMatch[3].split("/")[0] : undefined;
    return { owner: httpMatch[1], repo: httpMatch[2], branchHint };
  }
  const clean = s.replace(/^https?:\/\//i, "").replace(/^\/+|\/+$/g, "");
  const parts = clean.split("/").filter(Boolean);
  if (parts[0] === "github.com" && parts.length >= 3) return { owner: parts[1], repo: parts[2] };
  if (parts.length >= 2) return { owner: parts[parts.length - 2], repo: parts[parts.length - 1] };
  throw new Error("Invalid GitHub repo format. Use https://github.com/owner/repo or owner/repo");
}

function gitEnv(token?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
    HOME: os.tmpdir(),
    TMPDIR: os.tmpdir(),
    GIT_TERMINAL_PROMPT: "0",
    GIT_LFS_SKIP_SMUDGE: "1",
    LANG: "C",
  };
  delete env.GIT_CONFIG_COUNT;
  delete env.GIT_CONFIG_KEY_0;
  delete env.GIT_CONFIG_VALUE_0;
  const t = token && token.trim() ? token.trim() : undefined;
  if (t) {
    const b64 = Buffer.from(`x-access-token:${t}`, "utf8").toString("base64");
    env.GIT_CONFIG_COUNT = "1";
    env.GIT_CONFIG_KEY_0 = "http.extraHeader";
    env.GIT_CONFIG_VALUE_0 = `AUTHORIZATION: basic ${b64}`;
  }
  return env;
}

function cleanErr(msg: string) {
  return msg.replace(/https:\/\/[^\s@]+@github\.com/g, "https://github.com").slice(0, 600);
}

function runGit(args: string[], token?: string, timeout = 120000) {
  return execFileAsync("git", args, {
    env: gitEnv(token),
    timeout,
    maxBuffer: 16 * 1024 * 1024,
    cwd: os.tmpdir(),
  });
}

function isOptionBName(s: string) {
  return /^option[-_ ]?b$/i.test(s) || /^optionb/i.test(s) || s.toLowerCase().includes("option-b");
}

export async function syncOptionBFromGitHub(opts: {
  repoInput: string; branchInput?: string; folderInput?: string; token?: string;
}): Promise<OptionBSyncPayload> {
  const { owner, repo, branchHint } = parseRepoInput(opts.repoInput);
  const fullName = `${owner}/${repo}`;
  const httpsUrl = `https://github.com/${fullName}.git`;
  const token = opts.token?.trim() || undefined;

  // 1. List branches via git (works without GitHub REST rate limits!)
  let heads: string[] = [];
  let defaultBranch = "main";
  try {
    const { stdout } = await runGit(["ls-remote", "--symref", "--heads", httpsUrl], token, 45000);
    const lines = stdout.split("\n").filter(Boolean);
    for (const line of lines) {
      if (line.includes("ref: refs/heads/")) {
        const m = line.match(/ref:\s*refs\/heads\/(\S+)\s+HEAD/);
        if (m) defaultBranch = m[1];
      } else {
        const m = line.match(/refs\/heads\/(\S+)$/);
        if (m) heads.push(m[1]);
      }
    }
  } catch (e: unknown) {
    const msg = (e as { stderr?: string; message?: string })?.stderr || (e as Error)?.message || String(e);
    throw new Error(
      `Could not read GitHub repo "${fullName}" with git: ${cleanErr(String(msg))}.\n` +
      "If the repo is private, paste a Personal Access Token with 'repo' scope in the Token box (or run git clone locally). If the URL has a typo, fix it and retry."
    );
  }

  const branches = Array.from(new Set(heads));
  // Choose branch: explicit > option-b branch in repo > branch in URL > defaultBranch
  let branch = defaultBranch;
  const explicitB = opts.branchInput?.trim() || "";
  if (explicitB && explicitB !== "auto" && branches.includes(explicitB)) {
    branch = explicitB;
  } else {
    const bMatch = branches.find(b => isOptionBName(b));
    if (bMatch) branch = bMatch;
    else if (branchHint && branches.includes(branchHint)) branch = branchHint;
    else if (branches.includes(defaultBranch)) branch = defaultBranch;
    else if (branches.length) branch = branches[0];
  }

  // 2. Shallow clone chosen branch into /tmp (never inside /app so source files cannot affect tsc/build)
  const workDir = path.join(os.tmpdir(), `novaa_optb_${owner}_${repo}_${Date.now()}`.replace(/[^a-zA-Z0-9_/.-]/g, "_"));
  fs.rmSync(workDir, { recursive: true, force: true });
  try {
    await runGit(["clone", "--depth", "1", "--branch", branch, "--single-branch", httpsUrl, workDir], token, 150000);
  } catch (e: unknown) {
    const msg = (e as { stderr?: string; message?: string })?.stderr || (e as Error)?.message || String(e);
    fs.rmSync(workDir, { recursive: true, force: true });
    throw new Error(`git clone failed for branch "${branch}": ${cleanErr(String(msg))}`);
  }

  try {
    let commitSha = "";
    try {
      const { stdout } = await runGit(["-C", workDir, "rev-parse", "HEAD"], undefined, 10000);
      commitSha = stdout.trim();
    } catch {}

    // 3. Locate Option B folder inside repo (if present)
    const skipDirs = new Set([".git", "node_modules", ".next", "dist", "build", ".venv", "venv", "__pycache__"]);
    const foundDirs: { abs: string; rel: string }[] = [];
    const walkDirs = (dir: string, rel: string, depth: number) => {
      if (depth > 4) return;
      let entries: fs.Dirent[] = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (!e.isDirectory() || skipDirs.has(e.name)) continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        foundDirs.push({ abs: path.join(dir, e.name), rel: r });
        walkDirs(path.join(dir, e.name), r, depth + 1);
      }
    };
    walkDirs(workDir, "", 0);

    let targetFolder = (opts.folderInput ?? "").trim().replace(/^\/+|\/+$/g, "");
    if (targetFolder && fs.existsSync(path.join(workDir, targetFolder))) {
      // user specified folder exists
    } else if (isOptionBName(path.basename(targetFolder || "")) && targetFolder) {
      targetFolder = "";
    } else {
      const folderB = foundDirs
        .filter(d => /^option[-_ ]?b$/i.test(path.basename(d.rel)))
        .sort((a, b) => a.rel.split("/").length - b.rel.split("/").length)[0];
      targetFolder = folderB ? folderB.rel : "";
    }

    const baseAbs = path.join(workDir, targetFolder);
    const filesOnDisk: { abs: string; rel: string; fullRel: string; size: number }[] = [];
    const collect = (dir: string, rel: string) => {
      let entries: fs.Dirent[] = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (e.name.startsWith(".git") || skipDirs.has(e.name)) continue;
        const abs = path.join(dir, e.name);
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) {
          if (rel.split("/").length < 8) collect(abs, r);
        } else if (e.isFile()) {
          try {
            const st = fs.statSync(abs);
            filesOnDisk.push({ abs, rel: r, fullRel: targetFolder ? `${targetFolder}/${r}` : r, size: st.size });
          } catch {}
        }
      }
    };
    collect(baseAbs, "");
    filesOnDisk.sort((a, b) => a.rel.localeCompare(b.rel));

    const classify = (p: string): SyncedFile["kind"] => {
      const ext = path.extname(p).toLowerCase();
      if (ext === ".m") return "matlab";
      if (ext === ".cst") return "cst";
      if (ext === ".s1p" || ext === ".s2p" || ext === ".s3p") return "touchstone";
      if (ext === ".py") return "python";
      if ([".png", ".jpg", ".jpeg", ".webp", ".gif"].includes(ext)) return "image";
      if ([".ts", ".tsx", ".js", ".jsx", ".json", ".md", ".txt", ".csv", ".html", ".css", ".yaml", ".yml", ".txt", ".cfg", ".bas", ".vbs", ".bas"].includes(ext)) return "code";
      return "other";
    };

    const rawBase = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}`;
    const rawUrlFor = (fullRel: string) =>
      `${rawBase}/${fullRel.split("/").map(encodeURIComponent).join("/")}`;

    const mkFile = (f: typeof filesOnDisk[number], withContent: boolean): SyncedFile => {
      const kind = classify(f.rel);
      const out: SyncedFile = {
        path: f.rel, fullPathInRepo: f.fullRel, kind, size: f.size, rawUrl: rawUrlFor(f.fullRel),
      };
      if (!withContent) return out;
      try {
        if (kind === "matlab" || kind === "python" || (kind === "code" && f.size < 120000)) {
          out.content = fs.readFileSync(f.abs, "utf8").slice(0, 120000);
        } else if (kind === "touchstone" && f.size < 8 * 1024 * 1024) {
          const txt = fs.readFileSync(f.abs, "utf8");
          out.touchstone = parseTouchstone(txt, f.rel);
          out.content = txt.slice(0, 2000);
        } else if (kind === "image" && f.size < 1200000) {
          out.dataUrl = `data:image/${path.extname(f.rel).slice(1).replace("jpg", "jpeg")};base64,${fs.readFileSync(f.abs).toString("base64")}`;
        }
      } catch {}
      return out;
    };

    const maxLoad = (arr: typeof filesOnDisk, limit: number) => arr.slice(0, limit);
    const matList = filesOnDisk.filter(f => classify(f.rel) === "matlab");
    const tsList = filesOnDisk.filter(f => classify(f.rel) === "touchstone");
    const cstList = filesOnDisk.filter(f => classify(f.rel) === "cst");
    const pyList = filesOnDisk.filter(f => classify(f.rel) === "python");
    const imgList = filesOnDisk.filter(f => classify(f.rel) === "image");
    const codeList = filesOnDisk.filter(f => classify(f.rel) === "code");

    const allFilesSummary = filesOnDisk.slice(0, 1500).map(f => ({ path: f.rel, size: f.size, kind: classify(f.rel) }));

    return {
      owner, repo, fullName,
      repoUrl: `https://github.com/${fullName}`,
      branch, allBranches: branches, folder: targetFolder,
      commitSha, commitUrl: commitSha ? `https://github.com/${fullName}/commit/${commitSha}` : `https://github.com/${fullName}/tree/${branch}`,
      rootIsGitRepo: true,
      allFiles: allFilesSummary,
      matlabFiles: maxLoad(matList, 30).map(f => mkFile(f, true)),
      touchstoneFiles: maxLoad(tsList, 20).map(f => mkFile(f, true)),
      cstFiles: maxLoad(cstList, 40).map(f => mkFile(f, false)),
      pythonFiles: maxLoad(pyList, 25).map(f => mkFile(f, true)),
      imageFiles: maxLoad(imgList, 16).map(f => mkFile(f, true)),
      codeFiles: maxLoad(codeList, 40).map(f => mkFile(f, true)),
      note: `Pulled ${filesOnDisk.length} files from GitHub branch "${branch}"${targetFolder ? ` (folder "${targetFolder}")` : ""} at commit ${commitSha.slice(0, 7)}.`,
      syncedAt: new Date().toISOString(),
    };
  } finally {
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch {}
  }
}
