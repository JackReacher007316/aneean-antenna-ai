"use client";

import { useId, useState } from "react";
import {
  ArrowRight,
  ChevronRight,
  Box,
  FolderKanban,
  Layers3,
  LayoutTemplate,
  Plus,
  RefreshCw,
  Ruler,
  Search,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import {
  ANTENNAS,
  checkDesign,
  db,
  DEFAULT_DESIGN,
  designFromProject,
  ghz,
  typeName,
  type Design,
  type SavedDesign,
} from "@/lib/studio";
import { calculatePatch } from "@/lib/antenna";
import { PageHeading, PanelHeading, SelectField } from "./ui";
import { ParameterPanel, type SimulationProps } from "./Simulation";

export function AntennaDiagram({ type, detailed = false }: { type: string; detailed?: boolean }) {
  const uid = useId().replace(/:/g, "");
  const gradient = `url(#cu${uid})`;
  const printed = ["Patch", "Array", "Custom", "Vivaldi", "Spiral"].includes(type);
  return (
    <svg
      className="antenna-diagram"
      viewBox="0 0 520 298"
      aria-label={`${typeName(type)} schematic`}
      role="img"
    >
      <defs>
        <linearGradient id={`cu${uid}`} x2=".8" y2="1">
          <stop stopColor="#ffd497" />
          <stop offset=".48" stopColor="#ff994c" />
          <stop offset="1" stopColor="#d26228" />
        </linearGradient>
        <linearGradient id={`board${uid}`} x2="1" y2="1">
          <stop stopColor="#324954" />
          <stop offset="1" stopColor="#202e38" />
        </linearGradient>
        <pattern id={`dots${uid}`} width="8" height="8" patternUnits="userSpaceOnUse">
          <circle cx="4" cy="4" fill="#76a7c3" r="0.67" opacity=".55" />
        </pattern>
      </defs>
      {printed ? (
        <g transform="matrix(1.07 .48 -1.03 .62 260 140)">
          <path d="M-105 105H105V-105l6 6V111H-99Z" fill="#151a1f" />
          <path d="M-105 105H105V-105l5 5V110H-100Z" fill="#49616d" />
          <rect
            x="-105"
            y="-105"
            width="210"
            height="210"
            fill={`url(#board${uid})`}
            stroke="#678192"
            strokeWidth="1.4"
          />
          <rect x="-104" y="-104" width="208" height="208" fill={`url(#dots${uid})`} />
          {[-94, 94].map((x) =>
            [-94, 94].map((y) => (
              <circle key={`${x}${y}`} cx={x} cy={y} r="3" fill="#101419" stroke="#8399a7" />
            )),
          )}
          {type === "Patch" && (
            <path fill={gradient} stroke="#fdba78" d="M-68 -62H68V45H10V13H4V105H-4V13H-10V45H-68Z" />
          )}
          {type === "Custom" && <path d="M-33 -80H33V-33H80V33H33V80H-33V33H-80V-33H-33Z" fill={gradient} />}
          {type === "Array" && (
            <>
              {[-48, 48].map((x) =>
                [-52, 52].map((y) => (
                  <g key={`${x}${y}`}>
                    <rect x={x - 32} y={y - 26} width="64" height="52" fill={gradient} stroke="#ffc28c" />
                    <circle cx={x} cy={y + 13} r="2" fill="#704322" />
                  </g>
                )),
              )}
              <path
                fill="none"
                stroke="#ff994d"
                strokeWidth="4"
                d="M-48 -52V52 M48 -52V52 M-48 0H48 M0 0V105"
              />
            </>
          )}
          {type === "Vivaldi" && (
            <path d="M-85 -85 Q-4 -22 -4 48L-4 86H-85Z M85 -85Q4 -22 4 48V86H85Z" fill={gradient} />
          )}
          {type === "Spiral" && (
            <path
              d={`M0 0 ${Array.from({ length: 360 }, (_, i) => `L${(Math.cos(i / 10) * i) / 4.2} ${(Math.sin(i / 10) * i) / 4.2}`).join(" ")}`}
              fill="none"
              stroke={gradient}
              strokeWidth="7"
            />
          )}
          {detailed && (
            <g stroke="#77808d" strokeWidth="1" strokeDasharray="3 3" fill="none">
              <path d="M-105 105V133M105 105V133M-105 125H105M-105 -105H-137M-105 105H-137M-127 -105V105" />
            </g>
          )}
        </g>
      ) : (
        <g transform="translate(260 149) rotate(-18)">
          {type === "Horn" ? (
            <>
              <path d="M-164 -24H-104L121 -106V106L-104 24H-164Z" fill={gradient} />
              <ellipse cx="121" rx="46" ry="106" fill="#ab4d20" stroke="#ffae61" strokeWidth="6" />
            </>
          ) : type === "Loop" ? (
            <ellipse rx="152" ry="80" fill="none" stroke={gradient} strokeWidth="12" />
          ) : type === "Yagi" ? (
            <>
              <path d="M-170 0H170" stroke="#87959f" strokeWidth="6" />
              {Array.from({ length: 7 }, (_, i) => (
                <rect
                  key={i}
                  x={-155 + i * 50}
                  y={-99 + i * 6}
                  width="8"
                  height={198 - i * 12}
                  rx="3"
                  fill={gradient}
                />
              ))}
            </>
          ) : type === "Monopole" ? (
            <g transform="rotate(18)">
              <ellipse cy="78" rx="156" ry="43" fill="#354957" stroke="#768893" />
              <rect x="-6" y="-112" width="12" height="190" fill={gradient} rx="3" />
            </g>
          ) : (
            <>
              <path d="M-13 1V100 M13 1V100" stroke="#9babb4" strokeWidth="5" />
              <rect x="-185" y="-10" width="176" height="20" fill={gradient} rx="8" />
              <rect x="9" y="-10" width="176" height="20" fill={gradient} rx="8" />
            </>
          )}
        </g>
      )}
    </svg>
  );
}

export function Designer({
  props,
  goStudio,
  onNew,
}: {
  props: SimulationProps;
  goStudio: () => void;
  onNew: () => void;
}) {
  const { draft } = props;
  const design = checkDesign(draft) ? props.current : draft;
  const dims = calculatePatch(design.frequencyGhz, design.dielectric, design.thicknessMm);
  const l = dims.lambda0;
  const geometry: Record<string, [string, number][]> = {
    Dipole: [
      ["Total length", 0.48 * l],
      ["Arm length", 0.24 * l],
    ],
    Monopole: [
      ["Radiator height", 0.24 * l],
      ["Ground diameter", 0.6 * l],
    ],
    Horn: [
      ["Aperture width", l * 1.8],
      ["Flare length", l * 2.2],
    ],
    Loop: [
      ["Diameter", l / Math.PI],
      ["Circumference", l],
    ],
    Yagi: [
      ["Driver length", 0.48 * l],
      ["Reflector length", 0.51 * l],
      ["Boom length", l * 1.4],
    ],
    Vivaldi: [
      ["Aperture width", l * 0.65],
      ["Taper length", l * 1.2],
    ],
    Spiral: [
      ["Outer diameter", l * 0.52],
      ["Arm spacing", l / 34],
    ],
    Custom: [
      ["Starting arm length", dims.L],
      ["Starting arm width", dims.W * 0.38],
    ],
    Array: [
      ["Element width", dims.W],
      ["Element length", dims.L],
      ["Spacing", l / 2],
    ],
    Patch: [
      ["Patch width", dims.W],
      ["Patch length", dims.L],
      ["Guided λ", dims.lambdaG],
    ],
  };
  return (
    <div className="studio-grid designer-grid">
      <section className="panel design-view">
        <PanelHeading icon={Box} title="Geometry Preview">
          <span className="muted-label">{ghz(design.frequencyGhz)} GHz</span>
        </PanelHeading>
        <div className="board-display">
          <AntennaDiagram type={design.antennaType} detailed />
          <span>{typeName(design.antennaType)} · Schematic, not to scale</span>
        </div>
        <div className="designer-dims">
          <h3>
            <Ruler size={17} /> Starting dimensions
          </h3>
          <div>
            {[...(geometry[design.antennaType] || []), ["Free-space λ", l] as [string, number]].map(
              ([key, value]) => (
                <div key={key}>
                  <p>{key}</p>
                  <b>{value > 0 ? `${value.toFixed(2)} mm` : "Out of range"}</b>
                </div>
              ),
            )}
          </div>
        </div>
      </section>
      <ParameterPanel {...props} designer />
      <section className="panel template-list">
        <PanelHeading title="Antenna Library" icon={LayoutTemplate}>
          <button className="link-btn" onClick={onNew}>
            New design <Plus size={16} />
          </button>
        </PanelHeading>
        <div className="template-list-grid">
          {ANTENNAS.map((t) => (
            <button
              type="button"
              key={t.id}
              className={t.id === draft.antennaType ? "selected" : ""}
              onClick={() => props.change({ ...draft, antennaType: t.id })}
            >
              <AntennaDiagram type={t.id} />
              <span>
                <b>{t.name}</b>
                <small>{t.description}</small>
              </span>
            </button>
          ))}
        </div>
      </section>
      <div className="panel tips-panel">
        <PanelHeading title="Design Notes" icon={Layers3} />
        <div className="help-copy">
          <p>
            Dimensions are starting points for a resonant element, not manufacturing specifications. The
            selected feed and ground plane still need verification.
          </p>
          {draft.frequencyGhz > 20 && (
            <p>At millimeter-wave frequencies, check fabrication tolerances and dielectric loss carefully.</p>
          )}
          {draft.thicknessMm > l * 0.04 && (
            <p>
              This board is relatively thick for the selected wavelength. Try a thinner substrate before
              exporting.
            </p>
          )}
          <p>
            Simulate Design applies these changes to Studio. You can return to the last simulation at any
            time.
          </p>
        </div>
        <div className="stack-buttons">
          <button className="btn" onClick={() => props.ask()}>
            <Sparkles />
            Ask AI Assistant
          </button>
          <button className="btn" onClick={goStudio}>
            View last simulation <ChevronRight />
          </button>
        </div>
      </div>
    </div>
  );
}

const starters: Design[] = [
  DEFAULT_DESIGN,
  {
    ...DEFAULT_DESIGN,
    name: "ISM Band Dipole",
    antennaType: "Dipole",
    frequencyGhz: 2.45,
    targetGain: 1.8,
    substrate: "Air / Foam",
    dielectric: 1.05,
    thicknessMm: 3,
  },
  {
    ...DEFAULT_DESIGN,
    name: "Directional Yagi",
    antennaType: "Yagi",
    frequencyGhz: 5.8,
    targetGain: 11,
    substrate: "Air / Foam",
    dielectric: 1.05,
    thicknessMm: 3,
  },
];
type LibraryProps = {
  projects: SavedDesign[];
  open: (d: Design) => void;
  create: () => void;
  refresh: () => void;
  organize: () => void;
  error: string;
  loading: boolean;
};
export function ProjectLibrary({ projects, open, create, refresh, organize, error, loading }: LibraryProps) {
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState("Newest first");
  const filtered = projects
    .filter((p) =>
      `${p.name} ${p.frequencyGhz} ${p.substrate} ${typeName(p.antennaType)}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) =>
      order === "Oldest first"
        ? a.id - b.id
        : order === "Name A–Z"
          ? a.name.localeCompare(b.name)
          : b.id - a.id,
    );
  return (
    <>
      <PageHeading title="Projects" description="Saved designs and their latest simulation settings.">
        <button type="button" className="btn" onClick={organize}>
          <FolderKanban />
          AI Organizer
        </button>
        <button type="button" className="btn accent" onClick={create}>
          <Plus />
          New Design
        </button>
      </PageHeading>
      <div className="filters-bar">
        <label className="search-input">
          <Search size={17} />
          <input
            placeholder="Search projects…"
            aria-label="Search projects"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="action-row">
          <SelectField
            label="Sort projects"
            value={order}
            onChange={setOrder}
            items={["Newest first", "Oldest first", "Name A–Z"]}
            icon={SlidersHorizontal}
            compact
          />
          <button
            className="icon-btn"
            type="button"
            title="Refresh"
            aria-label="Refresh projects"
            onClick={refresh}
          >
            <RefreshCw className={loading ? "spinning" : ""} />
          </button>
        </div>
      </div>
      {error && <p className="error-message">{error}</p>}
      {!loading && !query && (
        <section className="starter-collection">
          <div className="input-row">
            <h2>Starter designs</h2>
            <span className="muted-label">Open in Studio</span>
          </div>
          <div>
            {starters.map((d) => (
              <button key={d.name} className="panel starter-item" onClick={() => open(d)}>
                <div className="board-display">
                  <AntennaDiagram type={d.antennaType} />
                </div>
                <span>
                  <b>{typeName(d.antennaType)}</b>
                  <small>
                    {ghz(d.frequencyGhz)} GHz · {d.polarization}
                  </small>
                </span>
                <ArrowRight size={17} />
              </button>
            ))}
          </div>
        </section>
      )}
      {!loading && (
        <h2 className="saved-heading">
          {query ? "Matching projects" : "Saved projects"} <span>{filtered.length}</span>
        </h2>
      )}
      {!loading && !filtered.length && (
        <div className="panel empty-state">
          <FolderKanban size={30} />
          <h2>{query ? "No matching projects" : "Your saved designs will appear here"}</h2>
          <p>
            {query
              ? "Search by name, antenna type, frequency or substrate."
              : "Open a sample or create your own antenna. Use Save Project to keep a snapshot."}
          </p>
          <button className="btn" onClick={() => (query ? setQuery("") : create())}>
            {query ? "Clear search" : "Create a design"}
            <ArrowRight />
          </button>
        </div>
      )}
      <div className="project-grid">
        {filtered.map((p) => (
          <button key={p.id} className="panel project-tile" onClick={() => open(designFromProject(p))}>
            <div className="board-display">
              <AntennaDiagram type={p.antennaType} />
            </div>
            <div className="tile-copy">
              <div className="input-row">
                <h2 title={p.name}>{p.name}</h2>
                <ArrowRight size={19} />
              </div>
              <p>
                {typeName(p.antennaType)} · {p.substrate}
              </p>
              <div className="tile-meta">
                <span>{ghz(p.frequencyGhz)} GHz</span>
                <span>{p.gainDbi?.toFixed(2) ?? "—"} dBi</span>
                <span>{p.s11Db != null ? `${db(p.s11Db, 1)} dB` : "—"}</span>
              </div>
              <small>{new Date(p.createdAt).toLocaleString()}</small>
            </div>
          </button>
        ))}
      </div>
    </>
  );
}
