"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  BrainCircuit,
  Check,
  CircleCheck,
  ExternalLink,
  KeyRound,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { ModelMode, ClubbedResponse } from "@/lib/models";
import { PageHeading, PanelHeading, Segment } from "./ui";

export const MODEL_MODE_LABEL: Record<ModelMode, string> = {
  club: "GLM + Kimi",
  glm: "GLM-5.3-Flash",
  kimi: "Kimi K3",
};
const modes = [
  ["club", "Both models"],
  ["glm", "GLM"],
  ["kimi", "Kimi"],
] as const;
const providers = [
  {
    key: "glm",
    name: "GLM-5.3-Flash",
    provider: "Z.ai",
    url: "https://z.ai/model-api",
    role: "Visual review of photos and diagrams, geometric details and design questions.",
  },
  {
    key: "kimi",
    name: "Kimi K3",
    provider: "Moonshot AI",
    url: "https://platform.moonshot.ai/console/api-keys",
    role: "Engineering guidance on field patterns, efficiency, matching and trade-offs.",
  },
  {
    key: "google",
    name: "Gemini · AI Studio",
    provider: "Google AI Studio",
    url: "https://aistudio.google.com/app/apikey",
    role: "Fast Gemini chat grounded in your live design parameters. Free-tier API key from Google AI Studio.",
  },
] as const;
interface Status {
  glm: { hasKey: boolean };
  kimi: { hasKey: boolean };
  google?: { hasKey: boolean };
  openrouter: { hasKey: boolean };
}
async function action(payload: Record<string, unknown>) {
  const res = await fetch("/api/models", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw Error("Connection failed. Try again.");
  return res.json();
}
export function DualModelsPanel({
  mode,
  setMode,
  goBack,
  openAI,
  astra,
  useAstra,
}: {
  mode: ModelMode;
  setMode: (m: ModelMode) => void;
  goBack: () => void;
  openAI: () => void;
  astra: boolean;
  useAstra: () => void;
}) {
  const [state, setState] = useState<Status | null>(null);
  const [glm, setGlm] = useState("");
  const [kimi, setKimi] = useState("");
  const [google, setGoogle] = useState("");
  const [router, setRouter] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [verified, setVerified] = useState<string[]>([]);
  const [prompt, setPrompt] = useState(
    "How do directivity, gain and realized gain differ for a 4.8 GHz patch array?",
  );
  const [result, setResult] = useState<ClubbedResponse | null>(null);
  const getState = async () => {
    const r = await fetch("/api/models");
    if (r.ok) setState(await r.json());
  };
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/models", { signal: ctrl.signal })
      .then((r) => r.json())
      .then(setState)
      .catch(() => {
        if (!ctrl.signal.aborted) setError("Could not load settings.");
      });
    return () => ctrl.abort();
  }, []);
  const configured = (k: "glm" | "kimi" | "google") =>
    k === "google" ? Boolean(state?.google?.hasKey) : Boolean(state?.[k]?.hasKey || state?.openrouter?.hasKey);
  async function submit(method: string, which?: string) {
    setBusy(which || method);
    setError("");
    setNotice("");
    try {
      const res = await action({
        action: method,
        which,
        glmKey: glm || undefined,
        kimiKey: kimi || undefined,
        googleKey: google || undefined,
        openrouterKey: router || undefined,
        mode,
        message: prompt,
      });
      if (res.error) throw Error(res.error);
      if (method === "chat") {
        setResult(res);
        return;
      }
      if (which && res.ok) {
        setVerified((keys) => Array.from(new Set([...keys, which])));
        setNotice(`${res.model} responded in ${res.latencyMs} ms.`);
        return;
      }
      setVerified([]);
      setGlm("");
      setKimi("");
      setGoogle("");
      setRouter("");
      await getState();
      setNotice(
        method === "clearKeys"
          ? "Browser keys cleared. Server configuration still applies."
          : "Keys saved. Test the connection before using the models.",
      );
    } catch (e) {
      if (which) setVerified((keys) => keys.filter((k) => k !== which));
      setError(e instanceof Error ? e.message : "Unable to update connections.");
    } finally {
      setBusy("");
    }
  }
  return (
    <>
      <PageHeading
        title="AI Models"
        description="Ram Antenna Core works without API keys. Add optional providers for cloud responses or image review."
      >
        <button className="btn" onClick={goBack}>
          <ArrowLeft />
          Integrations
        </button>
        <button className="btn accent" onClick={openAI}>
          <Sparkles />
          AI Assistant
        </button>
      </PageHeading>
      <AstraSettings configured={astra} activate={useAstra} />
      <div className="model-layout">
        {providers.map(({ key, name, provider, url, role }) => (
          <section className="panel block-panel" key={key}>
            <div className="input-row">
              <div className="panel-title">
                <BrainCircuit size={20} className="title-icon" />
                <h2>{name}</h2>
              </div>
              <span className={`tag${verified.includes(key) ? " ok" : ""}`}>
                {verified.includes(key) ? (
                  <>
                    <CircleCheck size={13} />
                    Verified
                  </>
                ) : configured(key) ? (
                  "Configured"
                ) : (
                  "Not connected"
                )}
              </span>
            </div>
            <p className="form-note">{role}</p>
            <div className="input-row">
              <a className="link-btn" target="_blank" href={url} rel="noreferrer">
                {provider} <ExternalLink size={14} />
              </a>
              <button
                className="btn small-btn"
                disabled={Boolean(busy) || !configured(key)}
                onClick={() => submit("verifyKey", key)}
              >
                {busy === key ? <Loader2 className="spinning" /> : <RefreshCw />}Test connection
              </button>
            </div>
          </section>
        ))}
        <section className="panel model-form">
          <PanelHeading icon={KeyRound} title="Provider keys" />
          <div className="modal-form">
            <label>
              <span>Z.ai</span>
              <input
                type="password"
                value={glm}
                autoComplete="off"
                placeholder={state?.glm.hasKey ? "Key saved" : "Z.ai API key"}
                onChange={(e) => setGlm(e.target.value)}
              />
            </label>
            <label>
              <span>Moonshot AI</span>
              <input
                type="password"
                value={kimi}
                autoComplete="off"
                placeholder={state?.kimi.hasKey ? "Key saved" : "Moonshot API key"}
                onChange={(e) => setKimi(e.target.value)}
              />
            </label>
            <label>
              <span>Google AI Studio · Gemini</span>
              <input
                type="password"
                value={google}
                autoComplete="off"
                placeholder={state?.google?.hasKey ? "Key saved" : "Google AI Studio API key (AIza…)"}
                onChange={(e) => setGoogle(e.target.value)}
              />
            </label>
            <label>
              <span>OpenRouter · for GLM and Kimi</span>
              <input
                type="password"
                value={router}
                autoComplete="off"
                placeholder={state?.openrouter.hasKey ? "Key saved" : "OpenRouter API key"}
                onChange={(e) => setRouter(e.target.value)}
              />
            </label>
            <p className="form-note">
              <ShieldCheck size={15} /> Saved as HTTP-only cookies for this browser. Requests to cloud models
              share your prompt or image with the configured providers.
            </p>
            <div className="action-row">
              <button className="btn" disabled={Boolean(busy)} onClick={() => submit("clearKeys")}>
                Clear keys
              </button>
              <button
                className="btn accent"
                disabled={Boolean(busy) || !(glm || kimi || router || google)}
                onClick={() => submit("saveKeys")}
              >
                <Check />
                Save keys
              </button>
            </div>
            {notice && (
              <p className="form-note" role="status">
                {notice}
              </p>
            )}
            {error && (
              <p className="error-message" role="alert">
                {error}
              </p>
            )}
          </div>
        </section>
        <section className="panel model-form">
          <PanelHeading icon={Sparkles} title="Compare Answers" />
          <div className="modal-form">
            <Segment items={modes} label="Cloud mode" value={mode} onChange={setMode} />
            <textarea
              className="code-area"
              aria-label="Model prompt"
              rows={5}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
            <p className="form-note">
              With both providers configured, the assistant combines their answers. Without a working
              provider, the response uses local guidance.
            </p>
            <button
              className="btn accent"
              disabled={Boolean(busy) || !prompt.trim()}
              onClick={() => submit("chat")}
            >
              {busy === "chat" ? <Loader2 className="spinning" /> : <Play />}Run comparison
            </button>
            {result && (
              <div className="cloud-result">
                <h3>
                  {result.live
                    ? result.synthesisLive
                      ? "Combined response"
                      : "Provider response"
                    : "Built-in guidance"}
                </h3>
                <p>{result.reply}</p>
                {result.models
                  .filter((m) => m.live)
                  .map((m) => (
                    <details key={m.model}>
                      <summary>
                        {m.label} · {m.latencyMs} ms
                      </summary>
                      <p>{m.text}</p>
                    </details>
                  ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </>
  );
}

function AstraSettings({ configured, activate }: { configured: boolean; activate: () => void }) {
  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [verified, setVerified] = useState(false);
  const [explain, setExplain] = useState(false);
  async function verify() {
    setChecking(true);
    setFeedback("");
    setVerified(false);
    try {
      const response = await fetch("/api/models/astra", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "check" }),
      });
      const data = await response.json();
      if (!response.ok || !data.accessible) throw Error(data.error || "Unable to check model access.");
      setVerified(true);
      setFeedback(`Model access confirmed in ${data.elapsedMs} ms. No completion was requested.`);
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : "Unable to check access.");
    } finally {
      setChecking(false);
    }
  }
  return (
    <section className="panel block-panel astra-panel">
      <div className="astra-connection">
        <div className="astra-meta">
          <span className="astra-symbol">
            <Sparkles size={23} />
          </span>
          <div>
            <div className="astra-header">
              <h2>GPT-6.3 Astra</h2>
              <span className="tag">Max</span>
              <span className={`tag${verified ? " ok" : ""}`}>
                {verified ? "Access verified" : configured ? "Key configured" : "Not configured"}
              </span>
            </div>
            <p>OpenAI Responses API · Max reasoning for RF design questions.</p>
          </div>
        </div>
        <div className="action-row">
          {configured ? (
            <>
              <button type="button" className="btn small-btn" onClick={verify} disabled={checking}>
                {checking ? <Loader2 className="spinning" /> : <RefreshCw />}Check access
              </button>
              <button type="button" className="btn accent small-btn" onClick={activate}>
                Use Astra Max
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn small-btn"
              aria-expanded={explain}
              onClick={() => setExplain(!explain)}
            >
              <KeyRound />
              {explain ? "Hide setup" : "Setup instructions"}
            </button>
          )}
        </div>
      </div>
      {explain && (
        <div className="astra-help">
          <p>
            Configure <code>OPENAI_API_KEY</code> in the server’s environment, then restart Ram Antenna. Your
            OpenAI API project must have access to <code>gpt-6.3-astra</code>. A ChatGPT subscription alone
            does not provide API access. Do not paste credentials in chat.
          </p>
          <p>
            When enabled, requests send the current RF parameters and your question to OpenAI. Solver files
            and pairing credentials are excluded. Ram Antenna Core works without a key.
          </p>
          <a
            className="link-btn"
            href="https://platform.openai.com/api-keys"
            target="_blank"
            rel="noreferrer"
          >
            OpenAI API keys
            <ExternalLink size={14} />
          </a>
        </div>
      )}
      {feedback && (
        <p role="status" className={verified ? "form-note" : "error-message"}>
          {feedback}
        </p>
      )}
    </section>
  );
}
