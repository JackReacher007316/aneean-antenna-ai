"use client";

import { installStaticApiShim } from "@/lib/staticApi";

/**
 * Installs the browser /api/* shim — only in static (static export) builds
 * where NEXT_PUBLIC_STATIC_EXPORT=1. In normal server builds this is a no-op.
 * Installed during first client render so it is active before any effects
 * in the page/panels fire fetches.
 */
export default function StaticApiShim() {
  if (process.env.NEXT_PUBLIC_STATIC_EXPORT === "1") {
    installStaticApiShim();
  }
  return null;
}
