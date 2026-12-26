"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  ArrowUpRight,
  BrainCircuit,
  ChevronDown,
  CircleCheck,
  FolderKanban,
  MessageSquarePlus,
  Sparkles,
  X,
} from "lucide-react";
import { DropMenu } from "./ui";
import { ghz, typeName, type Design, type Results } from "@/lib/studio";
import type { AiAction, WorkspaceSnapshot } from "@/lib/aiCore";
import type { ModelMode } from "@/lib/models";

interface Message {
  role: "user" | "assistant";
  text: string;
  actions?: AiAction[];
  provider?: string;
}
const engines = {
  core: "Ram Antenna Core",
  astra: "GPT-6.3 Astra · Max",
  club: "GLM + Kimi",
  glm: "GLM-5.3-Flash",
  kimi: "Kimi K3",
  gemini: "Gemini · AI Studio",
};
export type Engine = ModelMode | "core" | "astra" | "gemini";
interface DockProps {
  open: boolean;
  close: () => void;
  design: Design;
  result: Results;
  context: WorkspaceSnapshot;
  onAction: (a: AiAction) => void;
  engine: Engine;
  setEngine: (e: Engine) => void;
  astra: boolean;
  gemini: boolean;
}
export function AiDock({
  open,
  close,
  design,
  result,
  context,
  onAction,
  engine,
  setEngine,
  astra,
  gemini,
}: DockProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [query, setQuery] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [pendingEngine, setPendingEngine] = useState<Engine>("core");
  const unavailable = (engine === "astra" && !astra) || (engine === "gemini" && !gemini);
  const configure = () => act({ type: "navigate", tab: "models", label: "AI models" });
  const ref = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null),
    list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current!;
    if (open) {
      node.showModal();
      input.current?.focus();
    } else node.close();
  }, [open]);
  useEffect(() => {
    if (open && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [open, waiting, messages]);
  function act(action: AiAction) {
    ref.current?.close();
    close();
    onAction(action);
  }
  const send = async (raw: string) => {
    const message = raw.trim();
    if (!message || waiting || unavailable) return;
    setPendingEngine(engine);
    setQuery("");
    setWaiting(true);
    setMessages((m) => [...m, { role: "user", text: message }]);
    const local = engine === "core";
    try {
      const params = {
        freq: design.frequencyGhz,
        type: typeName(design.antennaType),
        substrate: design.substrate,
        er: design.dielectric,
        h: design.thicknessMm,
        gain: result.gain,
        s11: result.s11,
        vswr: result.vswr,
        bw: result.bandwidthGhz,
        eff: result.efficiency,
      };
      const response = await fetch(
        local
          ? "/api/ai-core"
          : engine === "astra"
            ? "/api/models/astra"
            : engine === "gemini"
              ? "/api/models/gemini"
              : "/api/models/chat",
        {
          cache: "no-store",
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: engine,
            message,
            context: local ? { ...context, simulation: params } : params,
          }),
        },
      );
      const data = await response.json();
      if (!response.ok || !data.reply)
        throw Error(data.error || "Unable to reach the assistant. Please try again.");
      const actions: AiAction[] = (data.actions || []).map((a: AiAction) =>
        a.type === "open-designer" ? { ...a, payload: data.intent } : a,
      );
      const source = local
        ? engines.core
        : engine === "astra"
          ? engines.astra
          : engine === "gemini"
            ? data.live
              ? engines.gemini
              : "Local guidance · Gemini unavailable"
            : data.live
            ? data.models
                .filter((m: { live: boolean }) => m.live)
                .map((m: { label: string }) => m.label)
                .join(" + ")
            : "Local guidance · Cloud model unavailable";
      setMessages((m) => [...m, { role: "assistant", text: data.reply, actions, provider: source }]);
    } catch (error) {
      setMessages((m) => [
        ...m,
        { role: "assistant", text: error instanceof Error ? error.message : "Please try again." },
      ]);
    } finally {
      setWaiting(false);
      input.current?.focus();
    }
  };
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-label="Ram Antenna AI Assistant"
      className="ai-drawer"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && e.clientX < e.currentTarget.getBoundingClientRect().left) close();
      }}
    >
      <div className="drawer-head">
        <div className="panel-title">
          <Sparkles size={21} className="title-icon" />
          <h2>AI Assistant</h2>
        </div>
        <div className="action-row">
          <button
            className="icon-btn"
            title="New conversation"
            aria-label="New conversation"
            disabled={waiting}
            onClick={() => setMessages([])}
          >
            <MessageSquarePlus />
          </button>
          <button aria-label="Close assistant" className="icon-btn" onClick={close}>
            <X />
          </button>
        </div>
      </div>
      <div className="drawer-context">
        <div>
          <span className="muted-label">Current simulation</span>
          <p>{design.name}</p>
        </div>
        <span className="tag">{ghz(result.resonantFreq)} GHz</span>
      </div>
      <div className="drawer-messages" ref={list} aria-live="polite">
        {messages.length === 0 && (
          <div className="drawer-intro">
            <Sparkles className="title-icon" size={28} />
            <h2>How can I help?</h2>
            <p>
              {engine === "astra"
                ? "Ask about the operating band, matching or gain of your current simulation."
                : "Ask about the current design, get help with your tools, or organize your workspace."}
            </p>
            {[
              "Explain my S11 and VSWR",
              "How can I improve the bandwidth?",
              "Design a 5.8 GHz Yagi antenna",
              engine === "core" ? "Connect CST and MATLAB" : "What should I verify in MATLAB and CST?",
            ].map((q) => (
              <button className="prompt" disabled={unavailable || waiting} key={q} onClick={() => send(q)}>
                {q}
                <ArrowUpRight size={16} />
              </button>
            ))}
            <button className="prompt" onClick={() => act({ type: "open-organizer", label: "AI Organizer" })}>
              <FolderKanban size={16} />
              AI Organizer
              <ArrowUpRight size={16} />
            </button>
          </div>
        )}
        {messages.map((m, i) => (
          <div className={`message ${m.role}`} key={i}>
            {m.provider && (
              <small>
                <Sparkles size={14} />
                {m.provider}
              </small>
            )}
            <p>{m.text}</p>
            {m.actions?.map((a) => (
              <button key={a.type} className="prompt" onClick={() => act(a)}>
                {a.label}
                <ArrowUpRight size={15} />
              </button>
            ))}
          </div>
        ))}
        {waiting && (
          <p className="waiting">
            {pendingEngine === "astra"
              ? "Astra is reviewing your question at max effort…"
              : pendingEngine === "gemini"
                ? "Gemini is reviewing your question…"
                : "Reviewing your question…"}
          </p>
        )}
      </div>
      <form
        className="drawer-form"
        onSubmit={(e) => {
          e.preventDefault();
          send(query);
        }}
      >
        {engine === "astra" && (
          <div className="astra-dock-note">
            {unavailable ? (
              <>
                <p>Astra Max requires OpenAI API access. No message has been sent.</p>
                <div className="action-row">
                  <button type="button" className="link-btn" onClick={configure}>
                    Setup instructions <ArrowUpRight size={14} />
                  </button>
                  <button type="button" className="link-btn" onClick={() => setEngine("core")}>
                    Use Ram Antenna Core
                  </button>
                </div>
              </>
            ) : (
              <p>
                OpenAI receives your prompt and RF parameters. Max effort can take longer and incurs API
                costs.
              </p>
            )}
          </div>
        )}
        {engine === "gemini" && (
          <div className="astra-dock-note">
            {unavailable ? (
              <>
                <p>Gemini needs a Google AI Studio API key. No message has been sent.</p>
                <div className="action-row">
                  <button type="button" className="link-btn" onClick={configure}>
                    Add Google key <ArrowUpRight size={14} />
                  </button>
                  <button type="button" className="link-btn" onClick={() => setEngine("core")}>
                    Use Ram Antenna Core
                  </button>
                </div>
              </>
            ) : (
              <p>
                Google AI Studio receives your prompt and your current RF parameters. Your key stays in this
                browser.
              </p>
            )}
          </div>
        )}
        <div className="chat-box">
          <input
            ref={input}
            aria-label="Ask Ram Antenna"
            placeholder="Ask Ram Antenna…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={3500}
          />
          <button
            aria-label="Send message"
            className="btn accent"
            disabled={!query.trim() || waiting || unavailable}
          >
            <ArrowUp size={18} />
          </button>
        </div>
        <div className="drawer-bottom">
          <DropMenu
            label="Assistant model"
            kind="model-switch"
            align="left"
            trigger={
              <>
                <BrainCircuit size={15} />
                {engines[engine]}
                <ChevronDown size={14} />
              </>
            }
          >
            {(Object.keys(engines) as Engine[]).map((id) => (
              <button type="button" key={id} onClick={() => setEngine(id)}>
                {engines[id]}
                {engine === id && <CircleCheck className="trailing" />}
              </button>
            ))}
            <hr />
            <button type="button" onClick={() => act({ type: "navigate", tab: "models", label: "Models" })}>
              Configure models <ArrowUpRight />
            </button>
          </DropMenu>
          <span className="muted-label">
            {engine === "core"
              ? "Built-in · No key required"
              : engine === "astra"
                ? astra
                  ? "OpenAI · Max"
                  : "Setup needed"
                : engine === "gemini"
                  ? gemini
                    ? "Google AI Studio"
                    : "Setup needed"
                  : "Cloud · Key required"}
          </span>
        </div>
      </form>
    </dialog>
  );
}
