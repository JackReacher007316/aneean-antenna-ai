import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Allow the dev server to be opened through preview/proxy hosts
  // (e.g. https://3000-<sandbox>.e2b.app) without HMR origin blocks.
  allowedDevOrigins: ["*.e2b.app"],
};

export default nextConfig;
