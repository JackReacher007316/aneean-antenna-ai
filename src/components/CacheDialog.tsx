"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AppWindow,
  CheckCircle2,
  CircleAlert,
  Database,
  Eraser,
  Layers,
  Loader2,
  Monitor,
  ShieldCheck,
} from "lucide-react";
import { clearSiteCaches, type CacheResult } from "@/lib/siteCache";
import { Modal } from "./ui";

export function CacheDialog({
  close,
  refresh,
  busy,
}: {
  close: () => void;
  refresh: () => void;
  busy: boolean;
}) {
  const router = useRouter();
  const [clearing, setClearing] = useState(false);
  const [report, setReport] = useState<CacheResult | null>(null);
  const done = report && report.app && !report.warnings.length;
  async function clear() {
    setClearing(true);
    try {
      const result = await clearSiteCaches();
      refresh();
      if (result.app) router.refresh();
      setReport(result);
    } catch {
      setReport({
        app: false,
        entries: 0,
        stores: 0,
        warnings: ["Some caches couldn’t be cleared. Try again."],
      });
    } finally {
      setClearing(false);
    }
  }
  return (
    <Modal
      title={done ? "Caches cleared" : report ? "Check cache reset" : "Clear caches?"}
      close={() => {
        if (!clearing) close();
      }}
    >
      {report ? (
        <div className="cache-outcome" role="status">
          {done ? (
            <CheckCircle2 size={28} className="positive" />
          ) : (
            <CircleAlert size={28} className="attention" />
          )}
          <div>
            <b>{done ? "Novaa Antenna refreshed" : "Some caches still need attention"}</b>
            <p>
              {report.entries + report.stores} temporary{" "}
              {report.entries + report.stores === 1 ? "item" : "items"} removed.{" "}
              {report.app ? "The site requested an HTTP cache reset where supported." : ""}
            </p>
          </div>
        </div>
      ) : (
        <>
          <p className="link-intro">
            Refresh Novaa Antenna on this browser and remove temporary copies. Your current design stays open.
          </p>
          <ul className="cache-list">
            <li>
              <AppWindow />
              <div>
                <b>Browser caches</b>
                <p>Cached site files and offline responses</p>
              </div>
            </li>
            <li>
              <Layers />
              <div>
                <b>Workspace caches</b>
                <p>Temporary app data and cached server views</p>
              </div>
            </li>
            <li>
              <Monitor />
              <div>
                <b>Solver previews</b>
                <p>Results and figures displayed in this tab</p>
              </div>
            </li>
          </ul>
        </>
      )}
      {report?.warnings.map((warning, i) => (
        <p key={i} className="link-error">
          {warning}
        </p>
      ))}
      {busy && (
        <p className="link-error" role="alert">
          Wait for the current operation to finish before clearing.
        </p>
      )}
      <div className="cache-keep">
        {done ? <ShieldCheck /> : <Database />}
        <span>Saved projects, source files, desktop jobs, sign-ins and AI settings are kept.</span>
      </div>
      <div className="modal-actions">
        {!done && (
          <button className="btn" type="button" disabled={clearing} onClick={close}>
            Cancel
          </button>
        )}
        <button
          type="button"
          className="btn accent"
          disabled={clearing || busy}
          onClick={done ? close : clear}
        >
          {!done && (clearing ? <Loader2 className="spinning" /> : <Eraser />)}
          {done ? "Done" : clearing ? "Clearing…" : report ? "Retry" : "Clear all caches"}
        </button>
      </div>
    </Modal>
  );
}
