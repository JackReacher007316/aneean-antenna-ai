"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  Activity,
  ArrowRight,
  Box,
  CircleAlert,
  CloudUpload,
  FileText,
  ImageIcon,
  Loader2,
  Plus,
  Upload,
  X,
} from "lucide-react";
import type { Tool, WorkspaceUpload } from "@/app/page";
import Image from "next/image";
import type { Design, Results } from "@/lib/studio";
import { refreshReferenceReport, responseCsv } from "@/lib/exports";
import { simulateDesign } from "@/lib/antenna";
import AnalyzerReport, { type Report } from "./AnalyzerReport";
import { PageHeading } from "./ui";

interface Upload {
  key: string;
  file: File;
  preview?: string;
  error?: string;
  report?: Report;
  sample?: boolean;
}
interface Props {
  input: RefObject<HTMLInputElement | null>;
  design: Design;
  onAsk: (d: Design, r: Results) => void;
  onWorkspace: (s: WorkspaceUpload) => void;
  onDesign: (d: Design) => void;
  onTool: (tool: Tool, script?: string, project?: File) => void;
  onModels: () => void;
  notify: (message: string, error?: boolean) => void;
}
export function Analyzer({ input, design, onAsk, onWorkspace, onDesign, onTool, onModels, notify }: Props) {
  const [files, setFiles] = useState<Upload[]>([]);
  const [selected, setSelected] = useState("");
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState("");
  const seq = useRef(0);
  const active = files.find((f) => f.key === selected) || files[0];
  const images = useRef(new Set<string>());
  useEffect(() => {
    const refs = images.current;
    return () => refs.forEach((url) => URL.revokeObjectURL(url));
  }, []);
  useEffect(() => {
    onWorkspace({
      files: files.map(({ file }) => ({ name: file.name, size: file.size, type: file.type })),
      analyses: files.flatMap(({ report }) => {
        if (!report) return [];
        const r = refreshReferenceReport(report, design);
        return [{ id: r.id, fileName: r.fileName, detectedFreqGhz: r.detectedFreq, s11Db: r.s11 }];
      }),
    });
  }, [files, onWorkspace, design]);
  const importFiles = useCallback(
    async (list: FileList | File[], sample = false) => {
      if (!list.length) return;
      const next: Upload[] = Array.from(list)
        .slice(0, 12)
        .map((file) => {
          const img = /\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name);
          const preview = img ? URL.createObjectURL(file) : undefined;
          if (preview) images.current.add(preview);
          return { key: `upload-${++seq.current}`, file, preview, sample };
        });
      setError(list.length > 12 ? "Only the first 12 files in this batch were imported." : "");
      setFiles((f) => [...next, ...f]);
      setSelected(next[0].key);
      for (const item of next) {
        const { file } = item;
        const apply = (patch: Partial<Upload>) =>
          setFiles((items) => items.map((f) => (f.key === item.key ? { ...f, ...patch } : f)));
        try {
          if (!file.size) throw Error("The file is empty.");
          const sweep = /\.(s\d+p|csv|txt|dat|touchstone)$/i.test(file.name);
          if (sweep && file.size > 8000000) throw Error("This sweep is too large. Use a sweep under 8 MB.");
          const res = await fetch("/api/analyze", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              fileName: file.name,
              fileSize: file.size,
              fileType: file.type,
              design,
              touchstoneText: sweep ? await file.text() : undefined,
            }),
          });
          const report = await res.json();
          if (!res.ok || !report.source) throw Error(report.error || "Unable to analyze the file.");
          if (report.warning) notify(report.warning, true);
          apply({ report });
        } catch (e) {
          apply({ error: e instanceof Error ? e.message : "Can't analyze the file." });
        }
      }
    },
    [design, notify],
  );
  function remove(item: Upload) {
    if (item.preview) {
      URL.revokeObjectURL(item.preview);
      images.current.delete(item.preview);
    }
    setFiles((items) => items.filter((f) => f.key !== item.key));
  }
  const browse = () => input.current?.click();
  const trySample = () =>
    importFiles(
      [
        new File([responseCsv(simulateDesign(design))], "sample-patch-array.csv", {
          type: "text/csv",
        }),
      ],
      true,
    );
  return (
    <>
      <input
        type="file"
        ref={input}
        hidden
        multiple
        accept=".s1p,.s2p,.s3p,.csv,.txt,.dat,.touchstone,.jpg,.jpeg,.png,.webp,.bmp,.gif,.cst,.bas,.pdf,.step,.stp,.stl,.dxf,.m,.mat,.fig,.py,.ipynb,.aedt,.hfss"
        onChange={(e) => {
          if (e.target.files) importFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <PageHeading
        title="File Analyzer"
        description="Inspect S-parameters, review reference images, and prepare files for your solver."
      >
        <button className="btn" onClick={trySample}>
          Try sample sweep
          <ArrowRight />
        </button>
        <button className="btn accent" onClick={browse}>
          <Upload />
          Import Files
        </button>
      </PageHeading>
      {error && <div className="error-message">{error}</div>}
      <div className={active ? "analyzer-layout" : ""}>
        <aside className="files-panel">
          <button
            className={`panel file-target ${active ? "short" : ""} ${drag ? "drag" : ""}`}
            onClick={browse}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              importFiles(e.dataTransfer.files);
            }}
          >
            <span className="target-icon">{active ? <Plus size={22} /> : <CloudUpload size={32} />}</span>
            <b>{drag ? "Release to import" : active ? "Add more files" : "Drop your antenna files here"}</b>
            {!active && (
              <>
                <span>
                  or <strong>browse files</strong> from your device
                </span>
                <small>Touchstone, CSV, images, CST projects, MATLAB scripts and more</small>
              </>
            )}
          </button>
          {files.length > 0 && (
            <div className="panel file-list">
              <h2>
                Files <span>{files.length}</span>
              </h2>
              {files.map((f) => (
                <div key={f.key} className={active === f ? "file-row selected" : "file-row"}>
                  <button className="file-item" onClick={() => setSelected(f.key)} title={f.file.name}>
                    {f.preview ? (
                      <Image unoptimized width={35} height={35} alt="" src={f.preview} />
                    ) : f.error ? (
                      <CircleAlert className="error-message" />
                    ) : f.report ? (
                      <FileText />
                    ) : (
                      <Loader2 className="spinning" />
                    )}
                    <span>
                      <b>{f.file.name}</b>
                      <small>
                        {(f.file.size / 1024).toFixed(1)} KB ·{" "}
                        {f.error
                          ? "Error"
                          : f.sample
                            ? "Sample"
                            : f.report?.source === "sweep"
                              ? "Sweep"
                              : f.report
                                ? (/\.(cst|bas)$/i.test(f.file.name) ? "CST project" : "Reference")
                                : "Importing"}
                      </small>
                    </span>
                  </button>
                  <button
                    title="Remove file"
                    aria-label={`Remove ${f.file.name}`}
                    className="icon-btn"
                    onClick={() => remove(f)}
                  >
                    <X size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {active?.preview && (
            <div className="panel file-preview">
              <a href={active.preview} target="_blank" rel="noreferrer">
                <Image unoptimized width={600} height={400} src={active.preview} alt={active.file.name} />
              </a>
            </div>
          )}
        </aside>
        {active ? (
          <div className="report-stack">
            {active.report ? (
              <AnalyzerReport
                key={active.key}
                file={active.file}
                preview={active.preview}
                sample={!!active.sample}
                onAsk={onAsk}
                report={refreshReferenceReport(active.report, design)}
                onDesign={onDesign}
                onTool={onTool}
                onModels={onModels}
              />
            ) : active.error ? (
              <div className="panel empty-state">
                <CircleAlert />
                <h2>Couldn’t read {active.file.name}</h2>
                <p>{active.error}</p>
                <button className="btn" onClick={browse}>
                  Choose another file
                </button>
              </div>
            ) : (
              <div className="panel empty-state">
                <Loader2 className="spinning" />
                <h2>Reading {active.file.name}</h2>
              </div>
            )}
          </div>
        ) : (
          <div className="analyzer-examples">
            <article className="panel block-panel">
              <Activity />
              <h2>Network data</h2>
              <p>
                Import S1P, S2P, S3P or a CSV with frequency in GHz and S11 in dB. Read the actual sweep, VSWR
                and bandwidth.
              </p>
            </article>
            <article className="panel block-panel">
              <ImageIcon />
              <h2>Photos & screenshots</h2>
              <p>
                Compare your image to the current design. Use optional vision analysis for feedback on visible
                details.
              </p>
            </article>
            <article className="panel block-panel">
              <Box />
              <h2>Engineering files</h2>
              <p>
                Organize project files, open MATLAB scripts in the editor and transfer CST work to the desktop
                bridge.
              </p>
            </article>
          </div>
        )}
      </div>
    </>
  );
}
