# aneean-antenna-ai

**Aneean AI Lab — AI-Powered Antenna Design Studio**
Clubbed dual-model AI (**GLM-5.3 Flash** by Zhipu + **Kimi K3** by Moonshot) fused via a Mixture-of-Agents engine, paired with CST/MATLAB-style figures, MATLAB Engine integration, Anaconda Python export and GitHub sync.

## 🌐 Live Site (permanent)
**https://jackreacher007316.github.io/aneean-antenna-ai/** — auto-deploys from `main` via GitHub Actions (`.github/workflows/pages.yml`) in static mode: the same physics/AI libraries run in your browser (`src/lib/staticApi.ts` answers `/api/*`), saved projects live in localStorage, and GLM/Kimi/GitHub calls go directly from the browser with your own keys. The full server build (`npm run build` without the env flag) additionally supports PostgreSQL persistence.

## Features
- **Dual-Model Club (MoA Fusion)**: GLM-5.3 Flash handles fast RF physics & MATLAB/CST math; Kimi K3 handles deep reasoning + **native vision analysis of uploaded antenna photos**. Both run in parallel and a Fusion Lead merges their answers into one expert response.
- **File Analyzer**: Upload JPG/PNG photos, screenshots, CST, PDF, STEP, S1P, MAT files → extracted dimensions & substrate table, radiation metrics, S11, farfield directivity (Phi=90 and Phi=0), S-parameters, 3D pattern map, Smith chart and improvement suggestions.
- **CST / MATLAB Figures**: Authentic polar farfield and S-parameter figures inside MATLAB figure chrome, PNG-exportable.
- **Antenna Designer**: Patch, Dipole, Yagi, Horn, Monopole, Spiral, Vivaldi, Custom — physics TLM + AI prediction.
- **MATLAB Verification**: AI vs MATLAB solver comparison table + verified figure images + downloadable `.m` scripts.
- **Anaconda Integration**: Environment view, package list, downloadable Python/scikit-rf/Meep scripts.

## Quick Start
```bash
npm install
npm run dev          # http://localhost:3000  (binds all interfaces in dev)
```

That's it — **no database required**. The studio runs fully in built-in simulation mode out of the box.

Optional persistence (saved Projects / Analyses):
```bash
cp .env.example .env   # set DATABASE_URL to your PostgreSQL
npm run db:push        # create tables from src/db/schema.ts
npm run dev
```

Production:
```bash
npm run build
npm run start          # serves on http://localhost:3000
```

## Scripts
| Script | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm run start` | Production build / serve |
| `npm run lint` | ESLint (must stay at zero problems) |
| `npm run typecheck` | TypeScript `--noEmit` |
| `npm run db:push` | Push Drizzle schema to `DATABASE_URL` |
| `npm run db:studio` | Drizzle Studio |

## Environment Variables (create `.env` locally — never commit `.env`)
Copy `.env.example` to `.env` and fill in your values:
- `DATABASE_URL` — *(optional)* PostgreSQL connection string; only used to persist saved projects/analyses. `/api/health` reports `not_configured` when unset instead of crashing.
- `ZHIPU_API_KEY` — GLM API key (`glm-5.3-flash`) from BigModel / Z.AI
- `GLM_BASE_URL` — `https://open.bigmodel.cn/api/paas/v4` (China) or `https://api.z.ai/api/paas/v4` (global)
- `MOONSHOT_API_KEY` — Kimi API key (`kimi-k3`) from platform.kimi.ai / platform.moonshot.ai
- `KIMI_BASE_URL` — `https://api.moonshot.ai/v1` (global) or `https://api.moonshot.cn/v1` (China)
- `GITHUB_TOKEN` — (optional) GitHub token for one-click push from the website

You can also enter GLM / Kimi API keys directly in the website's **AI Model Club → API Keys** panel (stored only in your browser session) without editing `.env`.

## Deploy (Vercel / any Node host)
1. Push this repo and import it — framework preset **Next.js**, build `npm run build`.
2. Add the env vars above only if you want live AI calls / DB persistence; the site builds and runs without them.
3. If you set `DATABASE_URL`, run `npm run db:push` once against that database.

Health check: `GET /api/health` → `{ ok, db: "connected" | "not_configured" | "unreachable", checkedAt }`.

## Clubbed AI Architecture
```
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
```

## Project Layout
```
src/app/page.tsx                  Main studio (Analyzer / Designer / MATLAB / Anaconda / AI / GitHub / Projects)
src/app/api/                      Route handlers (design, analyze, models, matlab, anaconda, github, health…)
src/components/                   ModelClubPanel, GitHubPanel, AnalyzerReport, CSTFigures, charts
src/lib/                          antenna physics, dualModels (MoA), matlabStyle, githubPush, clientTypes
src/db/                           Optional Drizzle/PostgreSQL (lazy — never blocks build or boot)
public/favicon.svg                Antenna favicon
```
