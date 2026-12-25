import { cookies } from "next/headers";

export const GH_COOKIE = "gh_token";

export async function getGhToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(GH_COOKIE)?.value || process.env.GITHUB_TOKEN || null;
}

export async function setGhTokenCookie(token: string) {
  const store = await cookies();
  store.set(GH_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production",
    path: "/", maxAge: 60 * 60 * 24 * 30,
  });
}

export async function clearGhTokenCookie() {
  const store = await cookies();
  store.delete(GH_COOKIE);
}

export async function ghFetch(path: string, token: string, init?: RequestInit) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "Antenna-AI-Lab",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try { data = JSON.parse(text); } catch {}
  if (!res.ok) {
    const msg = typeof data.message === "string" ? data.message : `GitHub API HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

export async function getGhUser(token: string) {
  const u = await ghFetch("/user", token);
  return {
    login: String(u.login || ""),
    name: String(u.name || u.login || ""),
    avatar_url: String(u.avatar_url || ""),
    html_url: String(u.html_url || ""),
    public_repos: Number(u.public_repos || 0),
  };
}

export async function listGhRepos(token: string) {
  const r = await ghFetch("/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member", token);
  const arr = Array.isArray(r) ? r : (r as unknown as unknown[]);
  return (Array.isArray(arr) ? arr : []).map((x) => {
    const repo = x as Record<string, unknown>;
    return {
      full_name: String(repo.full_name || ""),
      name: String(repo.name || ""),
      html_url: String(repo.html_url || ""),
      private: Boolean(repo.private),
      description: String(repo.description || ""),
      default_branch: String(repo.default_branch || "main"),
      updated_at: String(repo.updated_at || ""),
    };
  });
}

export async function createGhRepo(token: string, name: string, description: string, isPrivate: boolean) {
  const r = await ghFetch("/user/repos", token, {
    method: "POST",
    body: JSON.stringify({ name, description, private: isPrivate, auto_init: true }),
  });
  return {
    full_name: String(r.full_name || ""),
    html_url: String(r.html_url || ""),
    default_branch: String(r.default_branch || "main"),
  };
}

export interface CommitFile { path: string; content: string }

export async function pushFilesToRepo(
  token: string, fullName: string, branchInput: string | undefined, files: CommitFile[], message: string,
) {
  const [owner, repoName] = fullName.split("/");
  if (!owner || !repoName) throw new Error("Repository must be in owner/name format");
  const basePath = `/repos/${owner}/${repoName}`;

  const info = await ghFetch(basePath, token);
  const branch = branchInput?.trim() || String(info.default_branch || "main");

  // Try Git Trees API (single atomic commit for all files)
  try {
    const ref = await ghFetch(`${basePath}/git/ref/heads/${encodeURIComponent(branch)}`, token);
    const commitSha = String((ref.object as Record<string, unknown>)?.sha || "");
    if (commitSha) {
      const commit = await ghFetch(`${basePath}/git/commits/${commitSha}`, token);
      const baseTreeSha = String((commit.tree as Record<string, unknown>)?.sha || "");

      const tree = await ghFetch(`${basePath}/git/trees`, token, {
        method: "POST",
        body: JSON.stringify({
          base_tree: baseTreeSha,
          tree: files.map(f => ({ path: f.path, mode: "100644", type: "blob", content: f.content })),
        }),
      });
      const newCommit = await ghFetch(`${basePath}/git/commits`, token, {
        method: "POST",
        body: JSON.stringify({ message, tree: String(tree.sha), parents: [commitSha] }),
      });
      const sha = String(newCommit.sha);
      await ghFetch(`${basePath}/git/refs/heads/${encodeURIComponent(branch)}`, token, {
        method: "PATCH",
        body: JSON.stringify({ sha, force: false }),
      });
      return { sha, html_url: String(newCommit.html_url || `https://github.com/${fullName}/commit/${sha}`), branch };
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    // If it's not a missing branch / empty repo error, rethrow so user sees real permission errors
    if (!/Reference does not exist|Git Repository is empty|409|422/i.test(msg)) throw e;
  }

  // Fallback for brand-new empty repo: Contents API (initializes branch)
  let lastHtmlUrl = `https://github.com/${fullName}`;
  let lastSha = "";
  for (const f of files) {
    const encPath = f.path.split("/").map(encodeURIComponent).join("/");
    const res = await ghFetch(`${basePath}/contents/${encPath}`, token, {
      method: "PUT",
      body: JSON.stringify({
        message: `${message} — ${f.path}`,
        content: Buffer.from(f.content, "utf8").toString("base64"),
        branch,
      }),
    });
    lastSha = String((res.commit as Record<string, unknown>)?.sha || lastSha);
    lastHtmlUrl = String((res.commit as Record<string, unknown>)?.html_url || lastHtmlUrl);
  }
  return { sha: lastSha, html_url: lastHtmlUrl, branch };
}
