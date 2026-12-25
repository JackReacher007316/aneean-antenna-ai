"use client";

import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Clock3,
  FolderOpen,
  Loader2,
  Search,
  Settings2,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import type { AiAction, OrganizeItem } from "@/lib/aiCore";
import { Modal, PageHeading, PanelHeading, SelectField } from "./ui";

export interface Organization {
  groups?: Record<string, OrganizeItem[]>;
  autoSort?: boolean;
  memory?: Record<string, unknown>;
  activity?: { id: number; message: string; createdAt: string }[];
}
interface Props {
  data: Organization | null;
  loading: boolean;
  onSortNow: () => void;
  onToggleAuto: (enabled: boolean) => void;
  onClearMemory: () => void;
  onAction: (action: AiAction) => void;
}
function destination(category: string): AiAction {
  if (category.startsWith("MATLAB") || category.startsWith("CST"))
    return { type: "connect-bridge", label: category.startsWith("CST") ? "Open CST" : "Open MATLAB" };
  if (category.includes("Python")) return { type: "navigate", tab: "anaconda", label: "Python & Anaconda" };
  if (category.includes("Design")) return { type: "navigate", tab: "projects", label: "Go to Projects" };
  return { type: "navigate", tab: "analyzer", label: "Go to Analyzer" };
}
export function AiOrganizer({ data, loading, onSortNow, onToggleAuto, onClearMemory, onAction }: Props) {
  const [confirm, setConfirm] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All categories");
  const groups = Object.entries(data?.groups || {});
  const facts = Object.entries(data?.memory || {}).filter(([key]) => key !== "autoSort");
  const match = groups
    .map(([name, items]) => ({
      name,
      items: items.filter((it) =>
        [it.title, it.category, it.summary, it.tags.join(" ")]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      ),
    }))
    .filter((g) => g.items.length && (filter === "All categories" || g.name === filter));
  return (
    <>
      <PageHeading
        title="AI Organizer"
        description="Organize your workspace by file type without moving the original files."
      >
        <button
          className="btn"
          onClick={() => onAction({ type: "navigate", tab: "projects", label: "Projects" })}
        >
          <ArrowLeft />
          Projects
        </button>
        <button className="btn accent" disabled={loading} onClick={onSortNow}>
          {loading ? <Loader2 className="spinning" /> : <Wand2 />}Sort workspace
        </button>
      </PageHeading>
      <div className="organize-layout">
        <div className="report-stack">
          <div className="filters-bar">
            <label className="search-input">
              <Search size={16} />
              <input
                placeholder="Search files and designs…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <div className="action-row">
              <SelectField
                label="Filter categories"
                value={filter}
                onChange={setFilter}
                items={["All categories", ...groups.map(([g]) => g)]}
                compact
              />
            </div>
          </div>
          {!match.length && (
            <div className="panel empty-state">
              <FolderOpen size={32} />
              <h2>{groups.length ? "No matches" : "No files to sort yet"}</h2>
              <p>
                {groups.length
                  ? "Try a different category or search term."
                  : "Import files in Analyzer, save a design to start organizing."}
              </p>
              {groups.length ? (
                <button
                  className="btn"
                  onClick={() => {
                    setQuery("");
                    setFilter("All categories");
                  }}
                >
                  Reset filters
                </button>
              ) : (
                <button
                  className="btn"
                  onClick={() => onAction({ type: "navigate", tab: "analyzer", label: "Analyzer" })}
                >
                  Open Analyzer <ArrowRight />
                </button>
              )}
            </div>
          )}
          {match.map(({ name, items }) => (
            <section className="panel org-group" key={name}>
              <PanelHeading title={name} icon={FolderOpen}>
                <span className="tag">{items.length}</span>
              </PanelHeading>
              {items.map((it) => (
                <div className="org-row" key={it.refKey}>
                  <div>
                    <h3>{it.title}</h3>
                    <p>{it.summary}</p>
                  </div>
                  <span className={`tag${it.priority === "High" ? " warn" : ""}`}>{it.priority}</span>
                </div>
              ))}
              <button className="link-btn" onClick={() => onAction(destination(name))}>
                {destination(name).label}
                <ArrowRight size={14} />
              </button>
            </section>
          ))}
        </div>
        <aside className="report-stack">
          <div className="panel block-panel">
            <div className="panel-title">
              <Settings2 size={19} className="title-icon" />
              <h2>Preferences</h2>
            </div>
            <label className="check-row">
              <input
                type="checkbox"
                role="switch"
                checked={data?.autoSort !== false}
                onChange={(e) => onToggleAuto(e.target.checked)}
              />
              Auto-sort new items
            </label>
            <p className="form-note">
              Novaa Antenna Core groups uploads, designs and synced files as you work. No model key required.
            </p>
            {facts.length > 0 && (
              <div className="org-facts">
                {facts.map(([k, v]) => (
                  <div key={k}>
                    <small>{k.replace(/([A-Z])/g, " $1")}</small>
                    <b>{String(v)}</b>
                  </div>
                ))}
              </div>
            )}
            <button className="reset-btn" onClick={() => setConfirm(true)}>
              <Trash2 size={14} />
              Clear organizer & memory
            </button>
          </div>
          <div className="panel block-panel">
            <div className="panel-title">
              <Clock3 size={18} className="title-icon" />
              <h2>Activity</h2>
            </div>
            {data?.activity?.length ? (
              <div className="activity-list">
                {data.activity.map((a) => (
                  <div key={a.id}>
                    <Sparkles size={13} />
                    <div>
                      {a.message}
                      <small>{new Date(a.createdAt).toLocaleString()}</small>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="form-note">Sort history and changes to settings will appear here.</p>
            )}
          </div>
        </aside>
      </div>
      {confirm && (
        <Modal title="Clear organizer & memory?" close={() => setConfirm(false)}>
          <p className="form-note">
            This clears the workspace’s organizer, assistant history, preferences and saved context. Projects
            and original files are not deleted.
          </p>
          <div className="modal-actions">
            <button className="btn" onClick={() => setConfirm(false)}>
              Cancel
            </button>
            <button
              className="btn accent"
              onClick={() => {
                setConfirm(false);
                setFilter("All categories");
                onClearMemory();
              }}
            >
              Clear memory
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
