"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CircuitBoard,
  Code2,
  Download,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Info,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Save,
  Upload,
  X,
} from "lucide-react";
import { WorkspaceBar } from "@/components/WorkspaceBar";
import { Simulation, type SimulationProps } from "@/components/Simulation";
import { Designer, ProjectLibrary } from "@/components/DesignLibrary";
import { AiDock, type Engine } from "@/components/AiDock";
import { AiOrganizer, type Organization } from "@/components/AiOrganizer";
import { DualModelsPanel } from "@/components/DualModelsPanel";
import { Integrations } from "@/components/Integrations";
import { SolverStrip, LinkDialog } from "@/components/SolverLink";
import { CacheDialog } from "@/components/CacheDialog";
import { useDesktop } from "@/components/useDesktop";
import { DesktopRunMenu, type CSTSource } from "@/components/SolverPanels";
import type { LinkTarget } from "@/lib/bridgeClient";
import { removeObsoleteCaches } from "@/lib/siteCache";
import { Analyzer } from "@/components/Analyzer";
import { DropMenu, Modal, PageHeading, saveCanvas, saveSvg, SelectField } from "@/components/ui";
import { simulateDesign } from "@/lib/antenna";
import {
  ANTENNAS,
  checkDesign,
  DEFAULT_DESIGN,
  downloadText,
  fileSlug,
  ghz,
  kitUrl,
  materialOf,
  typeName,
  type Design,
  type Results,
  type SavedDesign,
  type Tab,
} from "@/lib/studio";
import { cutCsv, plotScript, responseCsv } from "@/lib/exports";
import type { AiAction, WorkspaceSnapshot } from "@/lib/aiCore";
import type { ModelMode } from "@/lib/models";

const pages = new Set<Tab>([
  "studio",
  "designer",
  "analyzer",
  "projects",
  "organizer",
  "integrations",
  "models",
  "anaconda",
]);
export type Tool = "bridge" | "matlab" | "cst";
const initialResult = simulateDesign(DEFAULT_DESIGN);
async function loadProjects(signal?: AbortSignal): Promise<SavedDesign[]> {
  const r = await fetch("/api/projects", { signal, cache: "no-store" });
  const list = await r.json();
  if (!r.ok || !Array.isArray(list)) throw new Error("Cannot load projects");
  return list;
}
async function loadOrganizer(signal?: AbortSignal): Promise<Organization | null> {
  const r = await fetch("/api/ai-core", { signal, cache: "no-store" });
  const data = await r.json();
  return data?.ok ? data : null;
}
export interface WorkspaceUpload {
  files: NonNullable<WorkspaceSnapshot["files"]>;
  analyses: NonNullable<WorkspaceSnapshot["analyses"]>;
}
export default function Home() {
  const [tab, setTab] = useState<Tab>("studio");
  const [draft, setDraft] = useState<Design>(DEFAULT_DESIGN);
  const [current, setCurrent] = useState<Design>(DEFAULT_DESIGN);
  const [result, setResult] = useState<Results>(initialResult);
  const [savedDesign, setSavedDesign] = useState<Design>(DEFAULT_DESIGN);
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<"save" | "rename" | "new" | null>(null);
  const [nextName, setNextName] = useState("");
  const [nextType, setNextType] = useState("Patch");
  const [status, setStatus] = useState<{ message: string; error?: boolean } | null>(null);
  const [saveError, setSaveError] = useState("");
  const [assistant, setAssistant] = useState(false);
  const [engine, setEngine] = useState<Engine>("core");
  const [astra, setAstra] = useState(false);
  const [gemini, setGemini] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/models/astra", { signal: ctrl.signal, cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (!ctrl.signal.aborted && data.configured) {
          setAstra(true);
          setEngine((prev) => (prev === "core" ? "astra" : prev));
        }
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, []);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/models/gemini", { signal: ctrl.signal, cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (!ctrl.signal.aborted && data.configured) setGemini(true);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, []);
  const [projects, setProjects] = useState<SavedDesign[]>([]);
  const [projectError, setProjectError] = useState("");
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [uploads, setUploads] = useState<WorkspaceUpload>({ files: [], analyses: [] });
  const fileInput = useRef<HTMLInputElement>(null);
  const [seedScript, setSeedScript] = useState<string>();
  const [review, setReview] = useState<{ design: Design; result: Results } | null>(null);
  const [tool, setTool] = useState<Tool>("bridge");
  const [desktopSource, setDesktopSource] = useState<CSTSource>({ path: "" });
  const desktop = useDesktop();
  const [linkTarget, setLinkTarget] = useState<LinkTarget | null>(null);
  const [cacheDialog, setCacheDialog] = useState(false);
  const showCaches = () => setCacheDialog(true);
  const showLinks = () => setLinkTarget("both");
  const [toolsMounted, setToolsMounted] = useState(false);
  // Source file previews and organizer cards come from the existing connector APIs.
  const [organizer, setOrganizer] = useState<Organization | null>(null);
  const [sorting, setSorting] = useState(false);
  const [copied, setCopied] = useState(false);
  const dirty = Object.keys(DEFAULT_DESIGN).some(
    (k) => draft[k as keyof Design] !== savedDesign[k as keyof Design],
  );
  // Live analytical preview: plots and solver panels follow the parameters as
  // they change. The Run/Save flow still validates and persists via /api/design.
  useEffect(() => {
    if (checkDesign(draft)) return;
    const id = setTimeout(() => {
      setCurrent(draft);
      setResult(simulateDesign(draft));
    }, 200);
    return () => clearTimeout(id);
  }, [draft]);
  const notify = useCallback((message: string, error = false) => setStatus({ message, error }), []);
  useEffect(() => {
    if (!status) return;
    const id = setTimeout(() => setStatus(null), 4200);
    return () => clearTimeout(id);
  }, [status]);
  useEffect(() => {
    removeObsoleteCaches();
    const sync = () => {
      const params = new URLSearchParams(location.search);
      const dest = params.get("tab");
      if (
        dest === "integrations" ||
        ["matlab", "cst", "bridge"].includes(String(dest))
      ) {
        const target = params.get("tool") || dest;
        setTool(
          target === "matlab" || target === "cst" || target === "bridge"
            ? target
            : "bridge",
        );
        setTab("integrations");
        setToolsMounted(true);
      } else setTab(pages.has(dest as Tab) ? (dest as Tab) : "studio");
      setLinkTarget(null);
      setCacheDialog(false);
      setAssistant(dest === "ai");
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const go = useCallback((destination: Tab, section: Tool = "bridge") => {
    setAssistant(false);
    setReview(null);
    setModal(null);
    setLinkTarget(null);
    setTab(destination);
    if (destination === "integrations") {
      setTool(section);
      setToolsMounted(true);
    }
    const suffix = destination === "integrations" && section !== "bridge" ? `&tool=${section}` : "";
    const path = location.pathname;
    const href = destination === "studio" ? path : `${path}?tab=${destination}${suffix}`;
    if (location.pathname + location.search !== href) history.pushState(null, "", href);
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);
  const selectCstSource = (source: CSTSource) => {
    if (desktop.devices.cst.phase === "running") {
      notify("Wait for the current CST job to finish before changing projects.", true);
      return;
    }
    desktop.resetResult("cst");
    setDesktopSource(source);
  };
  const openIntegration = (destination: Tool, script = "", project?: File) => {
    if (script) setSeedScript(script);
    if (project) selectCstSource({ path: "", file: project });
    go("integrations", destination);
  };
  const openAssistant = () => {
    setReview(null);
    setAssistant(true);
  };
  const refreshProjects = useCallback(async () => {
    setLoadingProjects(true);
    setProjectError("");
    try {
      setProjects(await loadProjects());
    } catch {
      setProjectError("Unable to load saved projects. Check your connection and refresh.");
    } finally {
      setLoadingProjects(false);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    loadProjects(controller.signal)
      .then(setProjects)
      .catch(() => {
        if (!controller.signal.aborted) setProjectError("Unable to load saved projects. Please refresh.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingProjects(false);
      });
    return () => controller.abort();
  }, []);
  const showOrganizer = tab === "organizer";
  useEffect(() => {
    const controller = new AbortController();
    loadOrganizer(controller.signal)
      .then(setOrganizer)
      .catch(() => {
        if (!controller.signal.aborted) setOrganizer(null);
      });
    return () => controller.abort();
  }, [showOrganizer]);
  const context = useMemo<WorkspaceSnapshot>(
    () => ({
      files: [...uploads.files],
      projects: projects.map(({ id, name, antennaType, frequencyGhz, gainDbi }) => ({
        id,
        name,
        antennaType,
        frequencyGhz,
        gainDbi,
      })),
      analyses: uploads.analyses,
    }),
    [uploads, projects],
  );
  const organize = useCallback(
    async (action: string, params: Record<string, unknown> = {}) => {
      setSorting(true);
      try {
        const r = await fetch("/api/ai-core", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, ...params }),
        });
        const data = await r.json();
        if (!data.ok) throw Error();
        setOrganizer(await loadOrganizer());
        if (params.reason === "manual") notify(`${data.organized.items.length} items sorted.`);
        if (action === "clearMemory") notify("Organizer and assistant memory cleared.");
      } catch {
        if (params.reason !== "auto") notify("Unable to update the organizer. Try again.", true);
      } finally {
        setSorting(false);
      }
    },
    [notify],
  );
  const autoSort = organizer?.autoSort;
  const lastSort = useRef<WorkspaceSnapshot | null>(null);
  useEffect(() => {
    if (
      !autoSort ||
      lastSort.current === context ||
      !(context.files?.length || context.projects?.length)
    )
      return;
    const id = setTimeout(() => {
      lastSort.current = context;
      organize("organize", { reason: "auto", snapshot: context });
    }, 500);
    return () => clearTimeout(id);
  }, [context, autoSort, organize]);
  const sortNow = () => organize("organize", { reason: "manual", snapshot: context });
  function openDesign(input: Design) {
    const error = checkDesign(input);
    if (error) {
      notify(error, true);
      return;
    }
    setCurrent(input);
    setDraft(input);
    setResult(simulateDesign(input));
    setSavedDesign(input);
    go("studio");
  }
  async function run(save = false) {
    if (busy) return;
    const input = { ...draft, name: save ? nextName.trim() : draft.name };
    const error = checkDesign(input);
    if (error) {
      if (save) setSaveError(error);
      else notify(error, true);
      return;
    }
    setBusy(true);
    setSaveError("");
    try {
      const res = await fetch("/api/design", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, save }),
      });
      const { saved, error: reason, ...next } = await res.json();
      if (!res.ok || !next.s11Curve || (save && !saved))
        throw Error(reason || "Could not calculate this design.");
      setCurrent(input);
      setDraft(input);
      setResult(next);
      setModal(null);
      if (saved) {
        setSavedDesign(input);
        setProjects((p) => [saved, ...p]);
        notify(`Saved “${input.name}” to Projects.`);
      } else {
        notify(`Simulation complete at ${ghz(input.frequencyGhz)} GHz.`);
      }
      if (tab === "designer") go("studio");
      else if (!save && window.matchMedia("(max-width:900px)").matches)
        window.scrollTo({
          top: 0,
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        });
    } catch (e) {
      const message = e instanceof Error ? e.message : "Unable to update this design.";
      if (save) setSaveError(message);
      else notify(message, true);
    } finally {
      setBusy(false);
    }
  }
  const importFile = () => {
    go("analyzer");
    fileInput.current?.click();
  };
  const begin = (kind: NonNullable<typeof modal>) => {
    setModal(kind);
    setNextName(kind === "new" ? "" : draft.name);
    setNextType("Patch");
    setSaveError("");
  };
  const fromAnalyzer = (d: Design) => {
    setDraft(d);
    go("designer");
  };
  function handleAiAction(action: AiAction) {
    if (action.type === "clear-cache") {
      showCaches();
      return;
    }
    if (action.type === "connect-solvers") {
      showLinks();
      return;
    }
    if (action.type === "download-kit") {
      location.assign(kitUrl);
      return;
    }
    if (action.type === "focus-upload") {
      importFile();
      return;
    }
    if (action.type === "sort-now") {
      go("organizer");
      sortNow();
      return;
    }
    if (action.type === "open-organizer") {
      go("organizer");
      return;
    }
    if (action.type === "connect-bridge" || action.type === "run-matlab") {
      openIntegration(action.label.includes("CST") ? "cst" : "matlab");
      return;
    }
    if (action.type === "open-designer") {
      if (review && !action.payload) {
        fromAnalyzer(review.design);
        return;
      }
      const intent = action.payload;
      if (intent) {
        const type = String(intent.antennaType || draft.antennaType).split(/[-/]/)[0];
        const m = materialOf(String(intent.substrate || draft.substrate));
        const antennaType =
          ANTENNAS.find((t) => t.id === type)?.id || (type === "Cross" ? "Custom" : draft.antennaType);
        setDraft({
          ...draft,
          antennaType,
          frequencyGhz: Math.min(40, Math.max(0.1, Number(intent.frequencyGhz) || draft.frequencyGhz)),
          dielectric: m.er,
          substrate: m.name,
          thicknessMm: m.h,
          name: typeName(antennaType),
        });
      }
      go("designer");
      return;
    }
    if (review && action.tab === "studio") {
      openDesign(review.design);
      return;
    }
    if (action.tab && pages.has(action.tab as Tab)) go(action.tab as Tab);
  }
  const slug = fileSlug(current.name);
  const simulation: SimulationProps = {
    draft,
    change: setDraft,
    current,
    result,
    dirty,
    busy,
    run: () => run(),
    nativeActions:
      desktop.devices.matlab.connection || desktop.devices.cst.connection ? (
        <DesktopRunMenu
          desktop={desktop}
          design={current}
          result={result}
          dirty={dirty || busy}
          openTool={openIntegration}
        />
      ) : undefined,
    ask: openAssistant,
    reset: () => {
      setDraft({ ...DEFAULT_DESIGN, name: current.name });
      notify("Default parameters restored.");
    },
  };
  const namePicker = (
    <DropMenu
      kind="project-name"
      label="Current design"
      align="left"
      trigger={
        <>
          <FolderOpen size={16} />
          <span>{draft.name}</span>
          <ChevronDown size={14} />
        </>
      }
    >
      <button onClick={() => begin("rename")}>
        <Pencil />
        Rename design
      </button>
      <button onClick={() => begin("new")}>
        <Plus />
        New design
      </button>
      <button onClick={() => go("projects")}>
        <FolderOpen />
        Open project
      </button>
      <hr />
      <button onClick={() => openDesign(DEFAULT_DESIGN)}>
        <Layers />
        Load sample
      </button>
    </DropMenu>
  );
  const exportMenu = (
    <DropMenu
      label="Export"
      kind="btn export-btn"
      trigger={
        <>
          <Download />
          Export
          <ChevronDown className="small" />
        </>
      }
    >
      <div className="drop-label">Last simulation</div>
      <button onClick={() => downloadText(`${slug}-sweep.csv`, responseCsv(result), "text/csv")}>
        <FileSpreadsheet />
        Frequency sweep · CSV
      </button>
      <button onClick={() => downloadText(`${slug}-radiation.csv`, cutCsv(result), "text/csv")}>
        <FileText />
        Radiation cuts · CSV
      </button>
      <button
        onClick={() =>
          downloadText(
            `${slug}.json`,
            JSON.stringify(
              { application: "Ram Antenna", source: "Analytical preview", design: current, result },
              null,
              2,
            ),
            "application/json",
          )
        }
      >
        <FileJson />
        Design &amp; results · JSON
      </button>
      {tab === "studio" && (
        <>
          <button
            onClick={() =>
              saveCanvas(document.querySelector<HTMLCanvasElement>("#radiation-view")!, `${slug}-pattern.png`)
            }
          >
            <ImageIcon />
            Radiation pattern · PNG
          </button>
          <button
            onClick={() =>
              saveSvg(document.querySelector<SVGSVGElement>("#studio-curve")!, `${slug}-response.png`)
            }
          >
            <ImageIcon />
            Response chart · PNG
          </button>
        </>
      )}
      <hr />
      <button onClick={() => downloadText("novaa_plots.m", plotScript(result, "matlab"))}>
        <FileCode2 />
        MATLAB plots · .m
      </button>
      <button onClick={() => go("anaconda")}>
        <Code2 />
        Python / Anaconda
      </button>
      <button onClick={() => openIntegration("matlab", plotScript(result, "matlab"))}>
        <CircuitBoard />
        Send plots to MATLAB
      </button>
    </DropMenu>
  );
  return (
    <>
      <WorkspaceBar tab={tab} go={go} openAI={openAssistant} link={showLinks} clear={showCaches} />
      {linkTarget && (
        <LinkDialog
          target={linkTarget}
          close={() => setLinkTarget(null)}
          desktop={desktop}
          visit={openIntegration}
        />
      )}
      {cacheDialog && (
        <CacheDialog
          busy={busy || desktop.busy}
          close={() => setCacheDialog(false)}
          refresh={() => {
            desktop.clearOutputs();
            void refreshProjects();
            loadOrganizer()
              .then(setOrganizer)
              .catch(() => notify("Could not refresh the organizer.", true));
          }}
        />
      )}

      <main className="shell page" key="workspace">
        {(tab === "studio" || tab === "designer") && (
          <>
            <div className="page-heading studio-heading">
              <div className="headline">
                <h1>{tab === "studio" ? "Simulation Studio" : "Antenna Designer"}</h1>
                <span className="title-rule" />
                {namePicker}
              </div>
              <div className="action-row">
                {tab === "studio" ? (
                  <button className="btn" onClick={importFile}>
                    <Upload />
                    Import File
                  </button>
                ) : (
                  <button className="btn" onClick={() => begin("new")}>
                    <Plus />
                    New Design
                  </button>
                )}
                {exportMenu}
                <button type="button" className="btn bright" disabled={busy} onClick={() => begin("save")}>
                  <Save />
                  Save Project
                </button>
              </div>
            </div>
            {tab === "studio" && (
              <SolverStrip
                desktop={desktop}
                open={setLinkTarget}
                visit={openIntegration}
                clear={showCaches}
              />
            )}
            {tab === "studio" ? (
              <Simulation {...simulation} />
            ) : (
              <Designer props={simulation} onNew={() => begin("new")} goStudio={() => go("studio")} />
            )}
            <div className="page-footnote">
              <span>
                <Info />{" "}
                {dirty
                  ? "Preview is live — plots follow your parameters. Run or save to store this design."
                  : "Analytical estimates · Validate your design with a full-wave solver."}
              </span>
              <button onClick={() => openIntegration("bridge")}>
                Desktop integrations <ArrowUpRight size={14} />
              </button>
            </div>
          </>
        )}
        <div hidden={tab !== "analyzer"}>
          <Analyzer
            input={fileInput}
            design={current}
            onAsk={(design, result) => {
              setReview({ design, result });
              setAssistant(true);
            }}
            onWorkspace={setUploads}
            onDesign={fromAnalyzer}
            onTool={openIntegration}
            onModels={() => go("models")}
            notify={notify}
          />
        </div>
        {tab === "projects" && (
          <ProjectLibrary
            projects={projects}
            loading={loadingProjects}
            error={projectError}
            refresh={refreshProjects}
            create={() => begin("new")}
            open={openDesign}
            organize={() => go("organizer")}
          />
        )}
        {tab === "organizer" && (
          <AiOrganizer
            data={organizer}
            loading={sorting}
            onSortNow={sortNow}
            onToggleAuto={(enabled) => organize("setAutoSort", { enabled })}
            onClearMemory={() => {
              lastSort.current = context;
              organize("clearMemory");
            }}
            onAction={handleAiAction}
          />
        )}
        {(toolsMounted || tab === "integrations") && (
          <div hidden={tab !== "integrations"}>
            <Integrations
              desktop={desktop}
              open={setLinkTarget}
              clear={showCaches}
              source={desktopSource}
              setSource={selectCstSource}
              seedScript={seedScript}
              onScript={setSeedScript}
              designResult={result}
              tool={tool}
              onTool={openIntegration}
              onExtras={go}
              design={current}
            />
          </div>
        )}
        {tab === "models" && (
          <DualModelsPanel
            mode={engine === "core" || engine === "astra" || engine === "gemini" ? "club" : engine}
            astra={astra}
            useAstra={() => {
              setEngine("astra");
              openAssistant();
            }}
            setMode={(m: ModelMode) => setEngine(m)}
            goBack={() => go("integrations")}
            openAI={openAssistant}
          />
        )}
        {tab === "anaconda" && (
          <>
            <PageHeading
              title="Python & Anaconda"
              description={`Replot the last simulation for ${current.name} in Python.`}
            >
              <button className="btn" onClick={() => go("integrations")}>
                <ArrowLeft />
                Integrations
              </button>
              <button
                className="btn accent"
                onClick={() => downloadText("novaa_plots.py", plotScript(result, "python"))}
              >
                <Download />
                Download .py
              </button>
            </PageHeading>
            <div className="integration-grid">
              <section className="panel block-panel">
                <h2>Run on your computer</h2>
                <div className="help-copy">
                  <p>
                    Use Python 3 with NumPy and Matplotlib. In your Anaconda prompt, activate the environment
                    where you want to run this script.
                  </p>
                  <pre>conda install numpy matplotlib</pre>
                  <p>Download the Python script and run it from the same folder.</p>
                  <pre>python novaa_plots.py</pre>
                  <p>
                    It saves both the response and radiation pattern to PNG files. It plots the studio
                    preview, not solver measurements.
                  </p>
                </div>
              </section>
              <section className="panel block-panel">
                <div className="input-row">
                  <h2>novaa_plots.py</h2>
                  <button
                    className="btn small-btn"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(plotScript(result, "python"));
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1800);
                      } catch {
                        notify("Copy is unavailable. Download the script instead.", true);
                      }
                    }}
                  >
                    {copied ? (
                      <>
                        <Check />
                        Copied
                      </>
                    ) : (
                      "Copy"
                    )}
                  </button>
                </div>
                <pre className="code-area">{plotScript(result, "python")}</pre>
              </section>
            </div>
          </>
        )}
      </main>
      <AiDock
        open={assistant}
        close={() => setAssistant(false)}
        context={context}
        design={review?.design ?? current}
        result={review?.result ?? result}
        onAction={handleAiAction}
        engine={engine}
        astra={astra}
        gemini={gemini}
        setEngine={setEngine}
      />
      {modal && (
        <Modal
          title={modal === "save" ? "Save Project" : modal === "new" ? "New Design" : "Rename Design"}
          close={() => {
            if (!busy) setModal(null);
          }}
        >
          <form
            className="modal-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!nextName.trim()) {
                setSaveError("Enter a design name.");
                return;
              }
              if (modal === "save") {
                run(true);
                return;
              }
              if (modal === "new") {
                setDraft({ ...DEFAULT_DESIGN, name: nextName.trim(), antennaType: nextType });
                go("designer");
              } else {
                setCurrent({ ...current, name: nextName.trim() });
                setDraft({ ...draft, name: nextName.trim() });
              }
              setModal(null);
            }}
          >
            <label>
              <span>{modal === "save" ? "Project name" : "Design name"}</span>
              <input
                placeholder="Enter a name"
                required
                autoFocus
                value={nextName}
                maxLength={120}
                onChange={(e) => setNextName(e.target.value)}
              />
            </label>
            {modal === "new" ? (
              <SelectField label="Antenna type" value={nextType} items={ANTENNAS} onChange={setNextType} />
            ) : (
              <p className="form-note">
                {modal === "save"
                  ? `${typeName(draft.antennaType)} · ${ghz(draft.frequencyGhz)} GHz · ${draft.substrate}. ${dirty ? "Preview is up to date — saving stores this exact design." : "Saves a new snapshot in Projects."}`
                  : "This updates the open design. Your saved snapshots won’t change."}
              </p>
            )}
            {saveError && <p className="error-message">{saveError}</p>}
            <div className="modal-actions">
              <button type="button" disabled={busy} className="btn" onClick={() => setModal(null)}>
                Cancel
              </button>
              <button className="btn accent" disabled={busy}>
                {busy ? (
                  <Loader2 className="spinning" />
                ) : modal === "save" ? (
                  <Save />
                ) : modal === "new" ? (
                  <ArrowRight />
                ) : (
                  <Check />
                )}
                {modal === "save" ? "Save Project" : modal === "new" ? "Create Design" : "Rename"}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {status && (
        <div role="status" className={`toast${status.error ? " toast-error" : ""}`}>
          {status.error ? <CircleAlert /> : <CircleCheck />}
          <p>{status.message}</p>
          <button aria-label="Dismiss" className="icon-btn" onClick={() => setStatus(null)}>
            <X />
          </button>
        </div>
      )}
    </>
  );
}
