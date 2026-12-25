# aneean-antenna-ai

**Aneean AI Lab — AI-Powered Antenna Design Studio**
Clubbed dual-model AI (**GLM-5.3 Flash** by Zhipu + **Kimi K3** by Moonshot) fused via a Mixture-of-Agents engine, paired with CST/MATLAB-style figures, MATLAB Engine integration, Anaconda Python export and GitHub sync.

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
npx drizzle-kit push
npm run build
npm run start
```

## Environment Variables (create `.env` locally — never commit `.env`)
Copy `.env.example` to `.env` and fill in your values:
- `DATABASE_URL` — PostgreSQL connection string
- `ZHIPU_API_KEY` — GLM API key (`glm-5.3-flash`) from BigModel / Z.AI
- `GLM_BASE_URL` — `https://open.bigmodel.cn/api/paas/v4` (China) or `https://api.z.ai/api/paas/v4` (global)
- `MOONSHOT_API_KEY` — Kimi API key (`kimi-k3`) from platform.kimi.ai / platform.moonshot.ai
- `KIMI_BASE_URL` — `https://api.moonshot.ai/v1` (global) or `https://api.moonshot.cn/v1` (China)
- `GITHUB_TOKEN` — (optional) GitHub token for one-click push from the website

You can also enter GLM / Kimi API keys directly in the website's **AI Model Club → API Keys** panel (stored only in your browser session) without editing `.env`.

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
