// Server-only helpers to assemble clean files to push to GitHub (never pushes .env or secrets)
import fs from "node:fs";
import path from "node:path";

export interface PushFile { path: string; content: string }

const ROOT_FILES = [
  "package.json", "tsconfig.json", "next.config.ts", "drizzle.config.json",
  "postcss.config.mjs", "eslint.config.mjs",
];

function collectSrc(dir: string, baseDir: string, out: PushFile[]) {
  if (!fs.existsSync(/* turbopackIgnore: true */ dir)) return;
  for (const entry of fs.readdirSync(/* turbopackIgnore: true */ dir, { withFileTypes: true })) {
    const full = path.join(/* turbopackIgnore: true */ dir, entry.name);
    if (entry.isDirectory()) {
      collectSrc(full, baseDir, out);
    } else if (entry.isFile() && /\.(ts|tsx|css)$/.test(entry.name)) {
      const rel = path.relative(baseDir, full).split(path.sep).join("/");
      out.push({ path: rel, content: fs.readFileSync(/* turbopackIgnore: true */ full, "utf8") });
    }
  }
}

export function readmeContent(repoName: string, mode: string) {
  return `# ${repoName}

**Aneean AI Lab — AI-Powered Antenna Design Studio**
Clubbed dual-model AI (**GLM-5.3 Flash** by Zhipu + **Kimi K3** by Moonshot) fused via a Mixture-of-Agents engine, paired with CST/MATLAB-style figures, MATLAB Engine integration, Anaconda Python export and GitHub sync.

## Features
- **Dual-Model Club (MoA Fusion)**: GLM-5.3 Flash handles fast RF physics & MATLAB/CST math; Kimi K3 handles deep reasoning + **native vision analysis of uploaded antenna photos**. Both run in parallel and a Fusion Lead merges their answers into one expert response.
- **File Analyzer**: Upload JPG/PNG photos, screenshots, CST, PDF, STEP, S1P, MAT files → extracted dimensions & substrate table, radiation metrics, S11, farfield directivity (Phi=90 and Phi=0), S-parameters, 3D pattern map, Smith chart and improvement suggestions.
- **CST / MATLAB Figures**: Authentic polar farfield and S-parameter figures inside MATLAB figure chrome, PNG-exportable.
- **Antenna Designer**: Patch, Dipole, Yagi, Horn, Monopole, Spiral, Vivaldi, Custom — physics TLM + AI prediction.
- **MATLAB Verification**: AI vs MATLAB solver comparison table + verified figure images + downloadable \`.m\` scripts.
- **Anaconda Integration**: Environment view, package list, downloadable Python/scikit-rf/Meep scripts.

## Quick Start
\`\`\`bash
npm install
npx drizzle-kit push
npm run build
npm run start
\`\`\`

## Environment Variables (create \`.env\` locally — never commit \`.env\`)
Copy \`.env.example\` to \`.env\` and fill in your values:
- \`DATABASE_URL\` — PostgreSQL connection string
- \`ZHIPU_API_KEY\` — GLM API key (\`glm-5.3-flash\`) from BigModel / Z.AI
- \`GLM_BASE_URL\` — \`https://open.bigmodel.cn/api/paas/v4\` (China) or \`https://api.z.ai/api/paas/v4\` (global)
- \`MOONSHOT_API_KEY\` — Kimi API key (\`kimi-k3\`) from platform.kimi.ai / platform.moonshot.ai
- \`KIMI_BASE_URL\` — \`https://api.moonshot.ai/v1\` (global) or \`https://api.moonshot.cn/v1\` (China)
- \`GITHUB_TOKEN\` — (optional) GitHub token for one-click push from the website

You can also enter GLM / Kimi API keys directly in the website's **AI Model Club → API Keys** panel (stored only in your browser session) without editing \`.env\`.

## Clubbed AI Architecture
\`\`\`
User Input (Chat / Antenna Photo)
        |
   +----+----+
   |         |
GLM-5.3    Kimi K3  (Vision + Deep Reasoning)
Flash       |
(Physics)   |
   |         |
   +----+----+
        |
  Aneean Fusion Lead (MoA synthesis)
        |
  Unified Antenna Report / Answer
\`\`\`
`;
}

export function envExampleContent() {
  return `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/aneean_db
ZHIPU_API_KEY=
GLM_BASE_URL=https://open.bigmodel.cn/api/paas/v4
GLM_MODEL=glm-5.3-flash
MOONSHOT_API_KEY=
KIMI_BASE_URL=https://api.moonshot.ai/v1
KIMI_MODEL=kimi-k3
GITHUB_TOKEN=
`;
}

export function gitignoreContent() {
  return `node_modules/\n.next/\nout/\nbuild/\n.env\n.env.*\n!.env.example\n*.log\n.DS_Store\nnext-env.d.ts\n`;
}

export function buildWebsiteFiles(baseDir: string, targetRepoName: string): PushFile[] {
  const files: PushFile[] = [];
  for (const rf of ROOT_FILES) {
    const full = path.join(/* turbopackIgnore: true */ baseDir, rf);
    if (fs.existsSync(/* turbopackIgnore: true */ full)) files.push({ path: rf, content: fs.readFileSync(/* turbopackIgnore: true */ full, "utf8") });
  }
  collectSrc(path.join(/* turbopackIgnore: true */ baseDir, "src"), baseDir, files);
  files.push({ path: "README.md", content: readmeContent(targetRepoName, "website") });
  files.push({ path: ".env.example", content: envExampleContent() });
  files.push({ path: ".gitignore", content: gitignoreContent() });
  // Filter out any stray dotenv files for safety
  return files.filter(f => !f.path.startsWith(".env") || f.path === ".env.example");
}

export function buildExportFiles(opts: {
  fileName: string; fileType: string; specRows?: { parameter: string; value: string }[];
  matlabCode: string; pythonCode: string; report: unknown; extraNotes?: string;
}): PushFile[] {
  const md = [
    `# Aneean Antenna Analysis — ${opts.fileName}`,
    "",
    `Exported from **Aneean AI Lab** (GLM-5.3 Flash + Kimi K3 clubbed engine).`,
    "",
    "## Antenna Specifications",
    "",
    "| Parameter | Value |",
    "| --- | --- |",
    ...(opts.specRows || []).map(r => `| ${r.parameter.replace(/\|/g, "/")} | ${r.value.replace(/\|/g, "/")} |`),
    "",
    opts.extraNotes ? `## AI Notes\n\n${opts.extraNotes}\n` : "",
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
