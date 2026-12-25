"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BridgeFailure,
  bridgeRequest,
  localBridgeAddress,
  type Pair,
  type Connection,
  type LinkTarget,
  type Solver,
  type BridgeHealth,
  type RunResult,
} from "@/lib/bridgeClient";

export const solvers: Solver[] = ["cst", "matlab"];
export const solverNames: Record<Solver, string> = { cst: "CST Studio", matlab: "MATLAB" };
export const solverIds = (target: LinkTarget) => (target === "both" ? solvers : [target]);
export interface Device {
  phase: "idle" | "connecting" | "connected" | "error" | "running";
  error?: string;
  connection?: Connection;
  output?: RunResult;
}
const emptyDevices: Record<Solver, Device> = { matlab: { phase: "idle" }, cst: { phase: "idle" } };
const message = (err: unknown) =>
  err instanceof Error ? err.message : "Check the desktop connection and try again.";
const isLost = (err: unknown) =>
  err instanceof BridgeFailure && (err.failure === "offline" || err.failure === "unpaired");
export const isBusy = (device: Device) => ["connecting", "running"].includes(device.phase);
export const statusOf = (device: Device) =>
  device.phase === "connected"
    ? device.connection?.batch
      ? "Batch ready"
      : "Connected"
    : device.phase === "connecting"
      ? "Connecting…"
      : device.phase === "running"
        ? "Running…"
        : device.phase === "error"
          ? "Unavailable"
          : "Disconnected";

// Session secrets and solver outputs are only held in this tab's memory. Both
// the toolbar and integration panes consume the same state; navigation doesn't
// drop a connection, and a late response can never restore a former session.
export function useDesktop() {
  const [session, setSession] = useState<Pair | null>(null);
  const [health, setHealth] = useState<BridgeHealth | null>(null);
  const [devices, setDevices] = useState(emptyDevices);
  const [busyPair, setBusyPair] = useState(false);
  const [checking, setChecking] = useState(false);
  const [pairError, setPairError] = useState("");
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const active = useRef<Pair | null>(null);
  const pending = useRef(new Set<string>());
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const busy = busyPair || solvers.some((id) => isBusy(devices[id]));
  const invalidated = useCallback((error: string) => {
    ++generation.current;
    active.current = null;
    controller.current?.abort();
    controller.current = null;
    pending.current.clear();
    setSession(null);
    setHealth(null);
    setDevices(emptyDevices);
    setPairError(error);
    setChecking(false);
    setCheckedAt(null);
    setBusyPair(false);
  }, []);
  useEffect(
    () => () => {
      controller.current?.abort();
    },
    [],
  );
  const update = useCallback(
    (id: Solver, device: Device) => setDevices((prev) => ({ ...prev, [id]: device })),
    [],
  );

  const check = useCallback(async () => {
    const pair = active.current;
    if (!pair || pending.current.has("health")) return;
    const stamp = generation.current;
    pending.current.add("health");
    setChecking(true);
    try {
      const data = await bridgeRequest<BridgeHealth>(
        pair.address,
        pair.code,
        "/status",
        undefined,
        11000,
        controller.current?.signal,
      );
      if (stamp !== generation.current || pair !== active.current) return;
      if (!data.realBridge || !data.ok || !data.matlab || !data.cst)
        throw Error("Received an invalid desktop response.");
      setHealth(data);
      setCheckedAt(new Date());
      setDevices((old) => {
        const next = { ...old };
        for (const id of solvers) {
          const d = old[id];
          if (!d.connection || isBusy(d) || data[id].busy) continue;
          if (data[id].connected === false)
            next[id] = {
              phase: "error",
              error: data[id].error || `${solverNames[id]} is no longer responding. Reconnect to continue.`,
            };
        }
        return next;
      });
    } catch (e) {
      if (stamp === generation.current && pair === active.current) invalidated(message(e));
    } finally {
      if (pair === active.current) {
        pending.current.delete("health");
        setChecking(false);
      }
    }
  }, [invalidated]);
  useEffect(() => {
    if (!session) return;
    const verify = () => {
      if (document.visibilityState === "visible") void check();
    };
    const timer = window.setInterval(verify, 20000);
    document.addEventListener("visibilitychange", verify);
    window.addEventListener("pageshow", verify);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", verify);
      window.removeEventListener("pageshow", verify);
    };
  }, [session, check]);

  const connect = useCallback(
    async (target: LinkTarget) => {
      const pair = active.current;
      if (!pair) return;
      ++generation.current;
      await Promise.all(
        solverIds(target).map(async (id) => {
          if (pending.current.has(id)) return;
          pending.current.add(id);
          update(id, { phase: "connecting" });
          try {
            const reply = await bridgeRequest<Connection>(
              pair.address,
              pair.code,
              `/${id}/connect`,
              {},
              265000,
              controller.current?.signal,
            );
            if (active.current !== pair) return;
            if (!reply.ok || !reply.real || !reply.method)
              throw Error(
                "The application didn’t confirm a session. Install the current desktop kit and retry.",
              );
            update(id, { phase: "connected", connection: reply });
            setCheckedAt(new Date());
          } catch (err) {
            if (active.current !== pair) return;
            if (isLost(err)) invalidated(message(err));
            else update(id, { phase: "error", error: message(err) });
          } finally {
            if (active.current === pair) {
              pending.current.delete(id);
              ++generation.current;
            }
          }
        }),
      );
    },
    [invalidated, update],
  );

  const pair = useCallback(
    async (address: string, code: string, target: LinkTarget | null) => {
      if (pending.current.has("pair") || active.current) return;
      pending.current.add("pair");
      setBusyPair(true);
      setPairError("");
      const stamp = ++generation.current;
      const ctrl = new AbortController();
      controller.current = ctrl;
      try {
        const credentials = { address: localBridgeAddress(address), code: code.trim() };
        const h = await bridgeRequest<BridgeHealth>(
          credentials.address,
          credentials.code,
          "/health",
          undefined,
          15000,
          ctrl.signal,
        );
        if (stamp !== generation.current) return;
        if (!h.ok || !h.realBridge || !h.matlab || !h.cst)
          throw Error("Expected the Novaa Antenna desktop bridge. Check the address and try again.");
        if (!(parseInt(h.bridgeVersion, 10) >= 2))
          throw Error(
            "An older bridge is running. Stop it and start the new Option A desktop kit, then paste its new code.",
          );
        active.current = credentials;
        setSession(credentials);
        setHealth(h);
        setCheckedAt(new Date());
        setBusyPair(false);
        pending.current.delete("pair");
        if (target) await connect(target);
      } catch (e) {
        if (stamp === generation.current) invalidated(message(e));
      }
    },
    [connect, invalidated],
  );

  const run = async (id: Solver, payload: Record<string, unknown> | File, monitorGhz?: number) => {
    const pair = active.current;
    const connection = devices[id].connection;
    if (!pair || !connection || pending.current.has(id)) return;
    ++generation.current;
    pending.current.add(id);
    update(id, { phase: "running", connection });
    const file = payload instanceof File;
    try {
      const response = await bridgeRequest<RunResult>(
        pair.address,
        pair.code,
        file ? "/cst/project" : `/${id}/run`,
        payload,
        id === "matlab" ? 640000 : 1800000,
        controller.current?.signal,
        monitorGhz,
      );
      if (active.current !== pair) return;
      if (!response.real || !response.ok)
        throw Error("No confirmed result received. Check the desktop terminal.");
      if (!file && typeof payload.code === "string") response.submittedScript = payload.code;
      if (id === "cst") {
        response.submittedName = file
          ? payload.name
          : payload.mode === "build"
            ? `${payload.shape === "cross" ? "Cross patch" : "Patch element"} · ${payload.patchL} × ${payload.patchW} mm · ${payload.f0Ghz} GHz`
            : String(payload.cstUrl || payload.cstLocalPath || "CST project")
                .split(/[\\/]/)
                .at(-1);
      }
      if (!file && payload.mode === "build" && typeof payload.f0Ghz === "number")
        response.frequency = payload.f0Ghz;
      update(id, { phase: "connected", connection, output: response });
      setCheckedAt(new Date());
    } catch (err) {
      if (active.current !== pair) return;
      if (isLost(err)) invalidated(message(err));
      else update(id, { phase: "connected", connection, error: message(err) });
    } finally {
      if (active.current === pair) {
        pending.current.delete(id);
        ++generation.current;
        void check();
      }
    }
  };

  const disconnect = () => {
    const pair = active.current;
    if (!pair || busy) return;
    invalidated("");
    // The bridge rotates its temporary code; it never quits the user's software.
    void bridgeRequest(pair.address, pair.code, "/disconnect", {}, 4500).catch(() => {});
  };
  const resetResult = (id: Solver) => {
    setDevices((prev) => {
      const device = prev[id];
      if (device.phase !== "connected" || (!device.output && !device.error)) return prev;
      return { ...prev, [id]: { ...device, error: undefined, output: undefined } };
    });
  };
  const clearOutputs = () => {
    setDevices((prev) => ({
      matlab: { ...prev.matlab, output: undefined },
      cst: { ...prev.cst, output: undefined },
    }));
    if (active.current) void check();
  };
  return {
    devices,
    session,
    health,
    busyPair,
    pairError,
    busy,
    checking,
    checkedAt,
    check,
    pair,
    connect,
    run,
    disconnect,
    clearOutputs,
    resetResult,
  };
}
export type Desktop = ReturnType<typeof useDesktop>;
