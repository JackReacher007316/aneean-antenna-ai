import type { NextConfig } from "next";

// NODE_ENV build switch: with NEXT_PUBLIC_STATIC_EXPORT=1 the app builds as a
// fully static site for GitHub Pages (/ram-antenna/ subpath — the repo name), where the
// in-browser staticApi shim answers /api/* calls. Default build (Vercel /
// local `next start`) is unchanged: server API routes included.
const isStaticExport = process.env.NEXT_PUBLIC_STATIC_EXPORT === "1";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Allow the dev server to be opened through preview/proxy hosts
  // (e.g. https://3000-<sandbox>.e2b.app) without HMR origin blocks.
  allowedDevOrigins: ["*.e2b.app"],
  ...(isStaticExport
    ? {
        output: "export",
        basePath: "/ram-antenna",
        images: { unoptimized: true },
      }
    : {}),
};

export default nextConfig;
