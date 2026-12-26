// Cache storage is scoped by the browser to the current site's origin. Saved
// designs, accounts, settings and source files are not cache entries.
const RELEASE = "direct-link-4";
const VERSION_KEY = "novaa-release";
const temporaryName =
  /^(?:novaa|aneean)[.:_-](?:(?:[a-z0-9]+[.:_-])*cache|cached|temp|preview-cache)(?:$|[.:_-])/i;

export interface CacheResult {
  entries: number;
  stores: number;
  app: boolean;
  warnings: string[];
}

async function clearCacheDatabases() {
  if (!window.indexedDB?.databases) return 0;
  const cacheDbs = (await window.indexedDB.databases()).filter(
    ({ name }) => name && temporaryName.test(name),
  );
  await Promise.all(
    cacheDbs.map(
      ({ name }) =>
        new Promise<void>((resolve, reject) => {
          const request = indexedDB.deleteDatabase(name!);
          request.onsuccess = () => resolve();
          request.onerror = request.onblocked = () =>
            reject(new Error("Close other tabs to clear offline caches."));
        }),
    ),
  );
  return cacheDbs.length;
}

// This release doesn't register a worker. An old offline worker could repopulate
// a deleted cache. Only detach this site's known worker entry points.
async function detachObsoleteWorkers() {
  if (!navigator.serviceWorker?.getRegistrations) return;
  for (const registration of await navigator.serviceWorker.getRegistrations()) {
    const worker = registration.active || registration.waiting || registration.installing;
    if (!worker) continue;
    const url = new URL(worker.scriptURL);
    if (
      url.origin === location.origin &&
      /^\/(?:novaa[-/])?(?:service-worker|sw)\.js$/i.test(url.pathname)
    ) {
      await registration.unregister();
    }
  }
}

export async function clearSiteCaches(trigger: "upgrade" | "reset" = "reset"): Promise<CacheResult> {
  const report: CacheResult = { entries: 0, stores: 0, app: false, warnings: [] };
  const run = async (warning: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch {
      report.warnings.push(warning);
    }
  };
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 12000);
  try {
    await run("Could not check for older offline workers.", detachObsoleteWorkers);
    await Promise.all([
      run("The server did not respond. Reconnect to refresh the site cache.", async () => {
        const response = await fetch("/api/cache/clear", {
          method: "POST",
          cache: "no-store",
          credentials: "same-origin",
          redirect: "error",
          headers: { "X-Novaa-Cache": trigger },
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok || !data.ok || (trigger === "reset" && !data.revalidated)) throw Error();
        report.app = true;
      }),
      run("Your browser blocked offline cache access.", async () => {
        if (!("caches" in window)) return;
        const stores = await window.caches.keys();
        for (const name of stores) if (await window.caches.delete(name)) report.stores++;
        if ((await window.caches.keys()).length) throw Error();
      }),
      run("Some temporary offline data is in use. Close other tabs and retry.", async () => {
        const removed = await clearCacheDatabases();
        report.entries += removed;
      }),
      ...(["localStorage", "sessionStorage"] as const).map((key) =>
        run("This browser restricted access to temporary storage.", async () => {
          const storage = window[key];
          for (let i = storage.length - 1; i >= 0; i--) {
            const k = storage.key(i);
            if (k && temporaryName.test(k)) {
              storage.removeItem(k);
              report.entries++;
            }
          }
        }),
      ),
    ]);
  } finally {
    window.clearTimeout(timer);
  }
  if (!report.warnings.length) {
    try {
      window.localStorage.setItem(VERSION_KEY, RELEASE);
    } catch {
      /* Storage can be unavailable in embedded previews. */
    }
  }
  return report;
}

let upgrade: Promise<CacheResult> | undefined;
export function removeObsoleteCaches() {
  // Never clear again on every render, route change, or Strict Mode remount.
  try {
    if (window.localStorage.getItem(VERSION_KEY) === RELEASE) return;
  } catch {
    /* Still try the HTTP cache in restricted browsers. */
  }
  upgrade ??= clearSiteCaches("upgrade");
}
