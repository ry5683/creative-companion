"use client";

import { useEffect, useState } from "react";
import { api, copyText, jsonRequest } from "@/lib/client";
import { BACKGROUND_HEADER } from "@/lib/idle";
import { useHosted } from "@/lib/useHosted";
import { warmUp, warmed } from "@/lib/warmUp";

const smallBtn = "inline-flex min-h-10 cursor-pointer items-center rounded-[10px] border border-stone-200 px-3 text-sm font-medium text-stone-800 hover:bg-stone-100 disabled:cursor-default disabled:opacity-60 sm:min-h-8";
const hint = "fs-13.5 leading-snug text-stone-600";

type Shown =
  | { step: "idle" }
  | { step: "making" }
  | { step: "code"; code: string; expiresAt: number }
  | { step: "connected"; app: "lightroom" | "resolve" | null }
  | { step: "expired" }
  | { step: "error"; message: string };

const APP_NAMES = { lightroom: "Lightroom", resolve: "Resolve" } as const;

function left(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Settings > Export from: signs the Lightroom plugin or the Resolve script
 * in while you're already signed in here, with a one-time code instead of a
 * sign-in email (src/lib/connectServer.ts). Once the plugin uses the code,
 * this says so on its own.
 */
const CONNECT_KEY = "plugin-connect";

/**
 * Asks whether connecting by code is set up on this server, ahead of time
 * (lib/warmUp), so the setup's step with this on it can arrive complete.
 * Not being able to ask counts as not set up.
 */
export function warmUpConnectEditingApp(): Promise<boolean> {
  return warmUp(CONNECT_KEY, () =>
    api<{ available: boolean }>("/api/plugin/connect", { headers: { [BACKGROUND_HEADER]: "1" } }).then(
      (r) => r.available,
      () => false,
    ),
  );
}

export function ConnectEditingApp() {
  const hosted = useHosted();
  const [shown, setShown] = useState<Shown>({ step: "idle" });
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  // Unknown until asked; off when the server isn't set up for it (no secret key).
  // Asked ahead of time (warmUpConnectEditingApp)? Then it shows complete right away.
  const [available, setAvailable] = useState<boolean | null>(() => warmed<boolean>(CONNECT_KEY) ?? null);

  useEffect(() => {
    if (!hosted || available !== null) return;
    let stopped = false;
    warmUpConnectEditingApp()
      .then((ok) => !stopped && setAvailable(ok))
      .catch(() => !stopped && setAvailable(false));
    return () => {
      stopped = true;
    };
  }, [hosted, available]);

  // A code past its time shows as ran out, without waiting for the next check.
  const live = shown.step === "code" && now < shown.expiresAt;
  const step = shown.step === "code" && !live ? "expired" : shown.step;
  const code = live && shown.step === "code" ? shown.code : null;

  // While a code is showing: tick the countdown, and ask every few seconds
  // whether the plugin has used it.
  useEffect(() => {
    if (!code) return;
    let stopped = false;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const state = await api<{ state: string; app?: "lightroom" | "resolve" | null }>(`/api/plugin/connect?code=${encodeURIComponent(code)}`, {
          // Checking on its own is not activity: it mustn't keep an idle session alive.
          headers: { [BACKGROUND_HEADER]: "1" },
        });
        if (stopped) return;
        if (state.state === "used") setShown({ step: "connected", app: state.app ?? null });
        else if (state.state === "expired") setShown({ step: "expired" });
      } catch {
        // A missed check is fine: the next one tries again.
      }
    };
    const poll = window.setInterval(check, 3000);
    const onVisible = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(tick);
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [code]);

  if (!hosted) {
    return <p className={hint}>On this computer the plugin and the script need no sign-in.</p>;
  }
  if (available === null) return null;
  if (!available) {
    return <p className={hint}>To connect, choose Sign in in the plugin or the script, and use the code we email you.</p>;
  }

  const makeCode = async () => {
    setShown({ step: "making" });
    setCopied(false);
    try {
      const made = await api<{ code: string; expiresAt: string }>("/api/plugin/connect", jsonRequest("POST", {}));
      setNow(Date.now());
      setShown({ step: "code", code: made.code, expiresAt: Date.parse(made.expiresAt) });
    } catch (error) {
      setShown({ step: "error", message: (error as Error).message });
    }
  };

  const copy = async () => {
    if (!code) return;
    try {
      await copyText(code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-2.5" data-testid="connect-editing-app">
      {step === "code" && shown.step === "code" ? (
        <div className="cc-rise max-w-md space-y-2.5 rounded-[14px] border border-[var(--line)] bg-[var(--ground)] p-3.5">
          <div className="flex flex-wrap items-center gap-3">
            <span
              aria-label={`Your code: ${shown.code.split("").join(" ")}`}
              className="select-all font-mono fs-26 font-semibold tracking-[0.14em] text-[var(--ink)]"
            >
              {shown.code}
            </span>
            <button type="button" className={smallBtn} onClick={copy}>
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <ul className="list-disc space-y-1 pl-5 fs-13.5 leading-snug text-stone-700">
            <li>
              <b className="font-medium text-stone-900">Lightroom Classic:</b> File &gt; Plug-in Extras &gt; Creative Companion &gt; Sign in, then type
              this code.
            </li>
            <li>
              <b className="font-medium text-stone-900">DaVinci Resolve:</b> Workspace &gt; Scripts &gt; Creative Companion, put it in Code, then Sign in.
            </li>
          </ul>
          <p className={hint}>
            Works once, for the next {left(shown.expiresAt - now)}. This page will say when it&apos;s connected.
          </p>
        </div>
      ) : shown.step === "connected" ? (
        <div className="cc-rise flex flex-wrap items-center gap-2">
          <p className="inline-flex items-center gap-2 text-sm font-medium text-stone-900" role="status">
            <i className="h-2 w-2 rounded-full bg-[var(--signal-ok)]" />
            {shown.app ? `${APP_NAMES[shown.app]} is connected.` : "Connected."} You can send shoots from it now.
          </p>
          <button type="button" className={smallBtn} onClick={() => void makeCode()}>
            Connect another
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={smallBtn} onClick={() => void makeCode()} disabled={step === "making"}>
            {step === "making" ? "Making a code…" : step === "expired" ? "Make a new code" : "Connect Lightroom or Resolve"}
          </button>
          <span className={hint}>
            {step === "expired" ? "That code ran out or was replaced." : "No email needed: you get a code to type in the plugin."}
          </span>
        </div>
      )}
      {shown.step === "error" && (
        <p role="alert" className="cc-rise fs-13 text-red-700">
          {shown.message}
        </p>
      )}
    </div>
  );
}
