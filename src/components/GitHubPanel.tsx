"use client";

import { useState, useEffect } from "react";
import {
  GitBranch, CheckCircle2, AlertTriangle, UploadCloud, PlusSquare, ExternalLink,
  RefreshCw, Lock, KeyRound, FolderGit2, FileCode, ShieldCheck, Search,
} from "lucide-react";

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.27-.01-1.17-.02-2.12-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.03 1.75 2.69 1.25 3.35.95.1-.74.4-1.25.72-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.59.23 2.76.11 3.05.74.81 1.18 1.83 1.18 3.09 0 4.41-2.69 5.38-5.26 5.67.41.35.78 1.05.78 2.12 0 1.53-.01 2.76-.01 3.14 0 .31.21.67.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"/>
    </svg>
  );
}

export default function GitHubPanel({ files, currentFileName }: {
  files: { name: string; size: number; type: string }[];
  currentFileName?: string;
}) {
  const [token, setToken] = useState("");
  const [tokenInSession, setTokenInSession] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [envToken, setEnvToken] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [scopes, setScopes] = useState("");
  const [repos, setRepos] = useState<any[]>([]);
  const [selectedRepo, setSelectedRepo] = useState("");
  const [repoSearch, setRepoSearch] = useState("");
  const [branch, setBranch] = useState("main");
  const [subfolder, setSubfolder] = useState("");
  const [mode, setMode] = useState<"website" | "export">("website");
  const [commitMsg, setCommitMsg] = useState("");
  const [error, setError] = useState("");
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [pushResult, setPushResult] = useState<any>(null);

  // New repo form
  const [newName, setNewName] = useState("aneean-antenna-ai");
  const [newDesc, setNewDesc] = useState("Aneean Antenna AI Lab — GLM-5.3 Flash + Kimi K3 clubbed studio");
  const [isPrivate, setIsPrivate] = useState(false);
  const [creating, setCreating] = useState(false);

  async function connectWith(tok: string) {
    setConnecting(true); setError("");
    try {
      const r = await fetch("/api/github", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "connect", token: tok }),
      });
      const d = await r.json();
      if (!d.ok) { setError(d.error || "Connection failed"); setUser(null); setConnecting(false); return; }
      setUser(d.user); setScopes(d.scopes || "");
      if (tok) {
        sessionStorage.setItem("aneean_gh_token", tok);
        setTokenInSession(true);
      }
      await fetchRepos(tok);
    } catch { setError("Network error while contacting GitHub."); }
    setConnecting(false);
  }

  async function fetchRepos(tok?: string) {
    setLoadingRepos(true);
    try {
      const r = await fetch("/api/github", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "repos", token: tok ?? token }),
      });
      const d = await r.json();
      if (d.ok) {
        setRepos(d.repos || []);
        if (d.repos?.length && !selectedRepo) {
          setSelectedRepo(d.repos[0].fullName);
          setBranch(d.repos[0].defaultBranch || "main");
        }
      }
    } catch {}
    setLoadingRepos(false);
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/github");
        const d = await r.json();
        if (!cancelled) setEnvToken(Boolean(d.envTokenConfigured));
      } catch {}
    })();
    // Restore a token saved earlier in this browser session (client-only).
    // setState runs in an async callback, never synchronously in the effect.
    Promise.resolve().then(() => {
      if (cancelled) return;
      try {
        const saved = sessionStorage.getItem("aneean_gh_token");
        if (saved) { setToken(saved); setTokenInSession(true); void connectWith(saved); }
      } catch {}
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const disconnect = () => {
    setUser(null); setToken(""); setRepos([]); setSelectedRepo(""); setPushResult(null);
    setTokenInSession(false); setError("");
    sessionStorage.removeItem("aneean_gh_token");
  };

  const onSelectRepo = (full: string) => {
    setSelectedRepo(full);
    const r = repos.find(x => x.fullName === full);
    if (r) setBranch(r.defaultBranch || "main");
    setPushResult(null);
  };

  const createRepo = async () => {
    setCreating(true); setError("");
    try {
      const r = await fetch("/api/github", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "createRepo", token, name: newName, description: newDesc, privateRepo: isPrivate }),
      });
      const d = await r.json();
      if (d.ok && d.repo) {
        await fetchRepos(token);
        setSelectedRepo(d.repo.fullName);
        setBranch(d.repo.defaultBranch || "main");
      } else setError(d.error || "Could not create repository");
    } catch { setError("Network error creating repository."); }
    setCreating(false);
  };

  const pushToGitHub = async () => {
    setPushing(true); setError(""); setPushResult(null);
    try {
      const effMode = mode === "export" && !files.length ? "website" : mode;
      const f = files[0];
      const r = await fetch("/api/github", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "push", token, repoFullName: selectedRepo, branch,
          subfolder, mode: effMode,
          fileName: f?.name || currentFileName || "antenna_design.cst",
          fileSize: f?.size || 152000, fileType: f?.type || "application/octet-stream",
          message: commitMsg || undefined,
        }),
      });
      const d = await r.json();
      if (d.ok) setPushResult(d);
      else setError(d.error || "Push failed");
    } catch { setError("Network error while pushing to GitHub."); }
    setPushing(false);
  };

  const filteredRepos = repos.filter(r => r.fullName.toLowerCase().includes(repoSearch.toLowerCase()));

  return (
    <div className="fade-up space-y-6">
      <div className="grid gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
        {/* Left column: connect + account */}
        <div className="space-y-4">
          <div className="glass rounded-3xl p-5">
            <h3 className="flex items-center gap-2 text-lg font-black text-white"><GitHubIcon className="h-5 w-5 text-white" /> Connect Your GitHub</h3>
            <p className="mt-1 text-xs text-slate-400">Connect once in your session to create repositories and push this website or antenna designs directly to GitHub.</p>

            {user ? (
              <div className="mt-4 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4">
                <div className="flex items-center gap-3">
                  {user.avatar && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={user.avatar} alt={user.login} className="h-12 w-12 rounded-full border-2 border-emerald-400" />
                  )}
                  <div>
                    <p className="font-black text-white">{user.name || user.login} <CheckCircle2 className="inline h-4 w-4 text-emerald-300" /></p>
                    <a href={user.htmlUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs font-semibold text-emerald-300 hover:underline">@{user.login} <ExternalLink className="h-3 w-3" /></a>
                  </div>
                </div>
                <div className="mt-3 text-xs text-slate-300">
                  <p>Scopes: <span className="rounded bg-[#060a14] px-2 py-0.5 font-mono text-[10px] text-cyan-300">{scopes || "granted"}</span></p>
                </div>
                <button onClick={disconnect} className="mt-3 w-full rounded-xl bg-[#060a14] py-2 text-xs font-bold text-slate-300 hover:text-white">Disconnect GitHub</button>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-400">GitHub Personal Access Token</label>
                  <div className="mt-1 flex gap-2">
                    <input type={showToken ? "text" : "password"} value={token} onChange={e => setToken(e.target.value)} placeholder="ghp_... or github_pat_..."
                      className="w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-2.5 text-sm text-white" />
                    <button onClick={() => setShowToken(s => !s)} className="rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 text-xs font-bold text-slate-300">{showToken ? "Hide" : "Show"}</button>
                  </div>
                </div>
                <button onClick={() => connectWith(token.trim())} disabled={connecting || !token.trim()} className="w-full rounded-xl bg-white py-3 text-sm font-black text-slate-900 hover:bg-slate-200 disabled:opacity-40">
                  {connecting ? "Connecting..." : "Connect GitHub →"}
                </button>
                {envToken && (
                  <button onClick={() => connectWith("")} disabled={connecting} className="w-full rounded-xl border border-cyan-500/40 bg-cyan-500/10 py-2.5 text-xs font-bold text-cyan-300">
                    Use GITHUB_TOKEN from server .env
                  </button>
                )}
                <a href="https://github.com/settings/tokens/new?scopes=repo&description=Aneean%20AI%20Lab" target="_blank" rel="noreferrer"
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-[#1e2d4a] bg-[#060a14] py-2.5 text-xs font-bold text-cyan-300 hover:border-cyan-500/50">
                  Generate token on GitHub (opens GitHub) <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <div className="rounded-xl bg-[#060a14] p-3 text-[11px] leading-relaxed text-slate-400">
                  <p className="font-bold text-slate-200">2 steps:</p>
                  <p>1. Click the link above → click green <b>Generate token</b> at bottom (leave <code className="text-cyan-300">repo</code> scope checked).</p>
                  <p>2. Copy the <code className="text-cyan-300">ghp_...</code> token and paste it above. Token is kept only in your tab session and sent straight to GitHub&apos;s API.</p>
                </div>
              </div>
            )}
            {error && <p className="mt-3 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}
          </div>

          {/* Create new repo */}
          {user && (
            <div className="glass rounded-3xl p-5">
              <h4 className="flex items-center gap-2 font-bold text-white"><PlusSquare className="h-4 w-4 text-lime-300" /> Create New Repository</h4>
              <input value={newName} onChange={e => setNewName(e.target.value)} placeholder="repo-name" className="mt-3 w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-2.5 text-sm text-white" />
              <input value={newDesc} onChange={e => setNewDesc(e.target.value)} placeholder="Description" className="mt-2 w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-2 text-xs text-white" />
              <div className="mt-3 flex items-center justify-between text-xs">
                <label className="flex items-center gap-2 text-slate-300"><input type="checkbox" checked={isPrivate} onChange={e => setIsPrivate(e.target.checked)} /> Private repository <Lock className="h-3 w-3 text-slate-500" /></label>
                <button onClick={createRepo} disabled={creating} className="rounded-lg bg-lime-400 px-4 py-2 font-black text-[#060a14] hover:bg-lime-300 disabled:opacity-50">
                  {creating ? "Creating..." : "+ Create Repo"}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right column: push to repo */}
        <div className="space-y-5">
          <div className="glass rounded-3xl p-5">
            <h3 className="flex items-center gap-2 text-lg font-black text-white"><UploadCloud className="h-5 w-5 text-cyan-400" /> Push Project to Your GitHub</h3>

            {!user ? (
              <div className="mt-4 rounded-2xl border border-dashed border-[#1e2d4a] bg-[#060a14] p-8 text-center">
                <GitHubIcon className="mx-auto h-12 w-12 text-slate-600" />
                <p className="mt-3 font-bold text-white">Connect your GitHub account first</p>
                <p className="mx-auto mt-1 max-w-md text-xs text-slate-400">Once connected on the left, you&apos;ll pick any of your repositories (or create a new one) and push this entire Aneean Antenna AI Lab website with one click.</p>
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                {/* Repo selector */}
                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Target Repository ({repos.length})</label>
                    <button onClick={() => fetchRepos(token)} className="flex items-center gap-1 text-xs text-cyan-300 hover:underline">
                      <RefreshCw className={`h-3 w-3 ${loadingRepos ? "animate-spin" : ""}`} /> Refresh list
                    </button>
                  </div>
                  <div className="mt-1.5 relative">
                    <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-500" />
                    <input value={repoSearch} onChange={e => setRepoSearch(e.target.value)} placeholder="Filter your repositories..." className="w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] py-2.5 pl-9 pr-3 text-xs text-white" />
                  </div>
                  <select value={selectedRepo} onChange={e => onSelectRepo(e.target.value)} size={Math.min(6, Math.max(3, filteredRepos.length))} className="mt-2 w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] p-2 text-sm text-white">
                    {filteredRepos.map(r => (
                      <option key={r.fullName} value={r.fullName}>{r.private ? "🔒 " : "🌐 "}{r.fullName} (branch: {r.defaultBranch})</option>
                    ))}
                    {filteredRepos.length === 0 && <option value="">No repositories found — create one on the left</option>}
                  </select>
                </div>

                {/* What to push */}
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-400">What to Push</label>
                  <div className="mt-2 grid gap-3 md:grid-cols-2">
                    <button onClick={() => setMode("website")} className={`rounded-2xl border p-4 text-left ${mode === "website" ? "border-cyan-400 bg-cyan-400/10" : "border-[#1e2d4a] bg-[#060a14]"}`}>
                      <p className="flex items-center gap-2 text-sm font-bold text-white"><FolderGit2 className="h-4 w-4 text-cyan-300" /> Full Website Source</p>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-400">Pushes this complete Next.js app (pages, CST figures, GLM-5.3 Flash + Kimi K3 dual engine, MATLAB & Anaconda routes, DB schema, README).</p>
                    </button>
                    <button onClick={() => setMode("export")} className={`rounded-2xl border p-4 text-left ${mode === "export" ? "border-cyan-400 bg-cyan-400/10" : "border-[#1e2d4a] bg-[#060a14]"}`}>
                      <p className="flex items-center gap-2 text-sm font-bold text-white"><FileCode className="h-4 w-4 text-lime-300" /> Antenna Design Bundle</p>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-400">Pushes the current antenna&apos;s specs, MATLAB .m script, Anaconda Python script, report.json and README — ready to run.</p>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Branch</label>
                    <input value={branch} onChange={e => setBranch(e.target.value)} placeholder="main" className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-2 text-sm text-white" />
                  </div>
                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Subfolder (optional)</label>
                    <input value={subfolder} onChange={e => setSubfolder(e.target.value)} placeholder="(root of repo)" className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-2 text-sm text-white" />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Commit Message</label>
                  <input value={commitMsg} onChange={e => setCommitMsg(e.target.value)} placeholder="Aneean AI Lab push" className="mt-1 w-full rounded-xl border border-[#1e2d4a] bg-[#060a14] px-3 py-2.5 text-sm text-white" />
                </div>

                <button onClick={pushToGitHub} disabled={pushing || !selectedRepo} className="flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-400 py-3.5 text-sm font-black text-[#060a14] hover:bg-cyan-300 disabled:opacity-40">
                  {pushing ? <RefreshCw className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                  {pushing ? "Committing to GitHub..." : `Push ${mode === "website" ? "Full Website" : "Antenna Bundle"} to ${selectedRepo || "GitHub"}`}
                </button>
                <p className="flex items-center gap-1.5 text-[11px] text-slate-500"><ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Security: .env, secrets and node_modules are never pushed. Only code + .env.example.</p>
              </div>
            )}
          </div>

          {pushResult && (
            <div className="fade-up rounded-3xl border border-emerald-500/40 bg-emerald-500/10 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h4 className="flex items-center gap-2 text-lg font-black text-emerald-300"><CheckCircle2 className="h-5 w-5" /> Pushed to GitHub successfully!</h4>
                <div className="flex gap-2">
                  <a href={pushResult.repoUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 rounded-lg bg-emerald-400 px-3 py-2 text-xs font-black text-[#060a14]">Open Repo <ExternalLink className="h-3 w-3" /></a>
                  <a href={pushResult.commitUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 rounded-lg bg-[#060a14] px-3 py-2 text-xs font-bold text-emerald-300">Commit {pushResult.shortSha}</a>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-200">
                <span className="rounded-lg bg-[#060a14] px-3 py-1.5">Branch: <b className="text-white">{pushResult.branch}</b></span>
                <span className="rounded-lg bg-[#060a14] px-3 py-1.5">Files pushed: <b className="text-cyan-300">{pushResult.filesCount}</b></span>
              </div>
              <details className="mt-3 rounded-xl bg-[#060a14] p-3 text-xs text-slate-300">
                <summary className="cursor-pointer font-bold text-slate-200">View pushed file list</summary>
                <ul className="mt-2 max-h-48 overflow-auto font-mono text-[11px] text-cyan-200">
                  {pushResult.paths.map((p: string) => <li key={p}>📄 {p}</li>)}
                </ul>
              </details>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
