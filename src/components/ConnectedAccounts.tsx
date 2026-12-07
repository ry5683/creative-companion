"use client";

import { useEffect, useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import { companionReact, companionSay } from "@/lib/companion/store";
import { askUpgrade, usePlan } from "@/lib/planClient";
import { PLANS } from "@/lib/plans";
import { CAN, CONNECT_KIND, PLATFORM_NAMES, type AccountView, type Platform } from "@/lib/social/accounts";
import { connectionsChanged } from "@/lib/social/useConnections";
import { NotifyToggle } from "./NotifyToggle";
import { BrandMark } from "./platformIcons";
import { Button, buttonClass } from "./ui";

/**
 * Settings, Connected accounts (Studio): the social accounts the companion
 * can post to, read replies from and learn results from. Each platform
 * connects through its own sign-in page, except Bluesky, which takes an
 * app password. What each platform allows is said in plain words.
 *
 * The list folds away behind a summary row (each platform with a green,
 * red or gray dot); it opens by itself when you come back from connecting,
 * follow a link to #accounts, or an account needs connecting again.
 */

const ABILITY_WORDS = (p: Platform) => {
  const can = CAN[p];
  const parts = [can.publish && "posts", can.comments && "replies", can.messages && "messages", can.results && "results"].filter(Boolean) as string[];
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
};

export function ConnectedAccounts() {
  const plan = usePlan();
  const locked = !!plan && !PLANS[plan.plan].features.has("autoPublish");
  const [accounts, setAccountsState] = useState<AccountView[] | null>(null);
  // The top bar's status dot follows every change made here.
  const setAccounts = (next: AccountView[]) => {
    setAccountsState(next);
    connectionsChanged(next);
  };
  // Back from a platform's sign-in page: the address says how it went. Settings renders only in the browser, so it can be read here.
  const [back] = useState(() => {
    const query = new URLSearchParams(window.location.search);
    const connected = query.get("connected") as Platform | null;
    return {
      connected: connected && PLATFORM_NAMES[connected] ? connected : null,
      as: query.get("as"),
      failed: query.get("connect_error")?.slice(0, 300) ?? null,
    };
  });
  const [error, setError] = useState<string | null>(back.failed);
  const [notice, setNotice] = useState<string | null>(
    back.connected ? `${PLATFORM_NAMES[back.connected]} is connected${back.as ? ` as ${back.as}` : ""}.` : null,
  );
  const [busy, setBusy] = useState<Platform | null>(null);
  const [bluesky, setBluesky] = useState(false);
  const [open, setOpen] = useState(() => !!(back.connected || back.failed) || window.location.hash === "#accounts");

  // The account menu links here: open the list, even when Settings is already showing.
  useEffect(() => {
    const onHash = () => {
      if (window.location.hash !== "#accounts") return;
      setOpen(true);
      document.getElementById("accounts")?.scrollIntoView({ block: "start" });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (back.connected) {
      companionReact("joy");
      companionSay(`${PLATFORM_NAMES[back.connected]} is connected. I'll take it from here.`, 2600);
    }
    if (back.connected || back.failed) window.history.replaceState(null, "", `${window.location.pathname}#accounts`);
  }, [back]);

  useEffect(() => {
    api<{ accounts: AccountView[] }>("/api/social")
      .then((r) => {
        setAccountsState(r.accounts);
        connectionsChanged(r.accounts);
        // One needs connecting again: show it rather than hide it in the fold.
        if (r.accounts.some((a) => a.connected && a.status === "reconnect")) setOpen(true);
        // Sent here from the account menu: bring the list into view once it's there.
        if (window.location.hash === "#accounts") requestAnimationFrame(() => document.getElementById("accounts")?.scrollIntoView({ block: "start" }));
      })
      .catch((cause) => setError((cause as Error).message));
  }, []);

  async function disconnect(platform: Platform) {
    setBusy(platform);
    setError(null);
    try {
      const r = await api<{ accounts: AccountView[] }>(`/api/social?platform=${platform}`, { method: "DELETE" });
      setAccounts(r.accounts);
      setNotice(`${PLATFORM_NAMES[platform]} is disconnected.`);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(null);
    }
  }

  /** Bluesky's form, or the upgrade sheet. Other platforms are links to their sign-in page. */
  function connect() {
    if (locked) askUpgrade({ plan: "studio", message: "Posting for you, on a calendar, comes with Studio." });
    else setBluesky(true);
  }

  return (
    <section id="accounts" aria-labelledby="accounts-title" className="glass scroll-mt-36 rounded-[20px] px-[18px] pb-4 pt-1">
      <h2 id="accounts-title" className="font-display mb-0.5 mt-3.5 flex items-center gap-2 text-[19px] font-bold leading-[1.1] text-[var(--ink)]">
        Connected accounts {locked && <span className="cc-mono !ml-auto">Studio</span>}
      </h2>
      <p className="mt-1.5 text-[13.5px] leading-snug text-stone-600">
        Connect your accounts and I&apos;ll post approved posts at the time you pick, draft replies to comments and messages, and learn from how
        each post does. I never post anything you haven&apos;t approved.
      </p>
      {notice && (
        <p role="status" className="mt-2 text-sm text-emerald-800">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {!accounts && !error && <p className="cc-sub mt-2">Checking your accounts…</p>}
      {accounts && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls="accounts-list"
          onClick={() => setOpen((o) => !o)}
          className="mt-3 flex min-h-11 w-full flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[12px] border border-[var(--line)] bg-[var(--ground)] px-3 py-2 text-left hover:border-[var(--ink-muted)]"
        >
          <span className="text-[14px] font-semibold text-[var(--ink)]">{open ? "Hide accounts" : "Show accounts"}</span>
          <span className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-1">
            {accounts
              .filter((a) => a.available || a.connected)
              .map((a) => {
                const state = !a.connected ? "off" : a.status === "reconnect" ? "attention" : "ok";
                return (
                  <span key={a.platform} className="inline-flex items-center gap-1.5 text-[13px] text-[var(--ink-muted)]">
                    <i
                      aria-hidden
                      className={`h-2 w-2 rounded-full ${state === "ok" ? "bg-[var(--signal-ok)]" : state === "attention" ? "bg-red-600" : "border border-[var(--ink-muted)]"}`}
                    />
                    {PLATFORM_NAMES[a.platform]}
                    <span className="sr-only">{state === "ok" ? ", connected" : state === "attention" ? ", needs connecting again" : ", not connected"}</span>
                  </span>
                );
              })}
          </span>
          <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={`h-4 w-4 shrink-0 text-[var(--ink-muted)] transition-transform ${open ? "rotate-180" : ""}`}>
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      )}
      {accounts && open && (
        <ul id="accounts-list" className="m-0 mt-2 grid list-none gap-0 p-0">
          {accounts.map((a) => (
            <li key={a.platform} className="grid gap-1 border-t border-[var(--line)] py-3 first:border-t-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <BrandMark brand={a.platform} className="h-5 w-5 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-[14.5px] font-semibold text-[var(--ink)]">{PLATFORM_NAMES[a.platform]}</span>
                  <span className="block text-[13px] text-[var(--ink-muted)]">
                    {a.connected
                      ? a.status === "reconnect"
                        ? "Stopped accepting the connection. Connect again."
                        : `Connected${a.handle ? ` as ${a.handle}` : a.name ? ` as ${a.name}` : ""}`
                      : a.available
                        ? `For ${ABILITY_WORDS(a.platform)}`
                        : "Not available yet"}
                  </span>
                </span>
                <span className="ml-auto flex gap-1.5">
                  {a.connected && a.status === "ok" ? (
                    <Button variant="quiet" disabled={busy === a.platform} onClick={() => void disconnect(a.platform)}>
                      Disconnect
                    </Button>
                  ) : a.available && !locked && CONNECT_KIND[a.platform] === "oauth" ? (
                    // A plain link: the server sends it on to the platform's own sign-in page.
                    <a href={`/api/social/connect/${a.platform}`} className={buttonClass(a.status === "reconnect" ? "primary" : "secondary")}>
                      {a.status === "reconnect" ? "Connect again" : "Connect"}
                    </a>
                  ) : (
                    <Button variant={a.status === "reconnect" ? "primary" : "secondary"} disabled={!a.available} onClick={connect}>
                      {a.status === "reconnect" ? "Connect again" : "Connect"}
                    </Button>
                  )}
                </span>
              </div>
              {CAN[a.platform].note && <p className="m-0 text-[12.5px] leading-snug text-[var(--ink-muted)]">{CAN[a.platform].note}</p>}
              {a.platform === "bluesky" && bluesky && !a.connected && (
                <BlueskyForm
                  onDone={(next) => {
                    setAccounts(next);
                    setBluesky(false);
                    setNotice("Bluesky is connected.");
                    companionReact("joy");
                  }}
                  onCancel={() => setBluesky(false)}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {!locked && accounts && (
        <div className="mt-3">
          <NotifyToggle />
        </div>
      )}
    </section>
  );
}

function BlueskyForm({ onDone, onCancel }: { onDone: (accounts: AccountView[]) => void; onCancel: () => void }) {
  const [handle, setHandle] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field =
    "w-full max-w-[280px] rounded-[11px] border-[1.5px] border-[var(--field-edge)] bg-[var(--ground)] px-3 py-[9px] text-base text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--ink)] focus:outline-none sm:text-[15px]";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ accounts: AccountView[] }>("/api/social", jsonRequest("POST", { platform: "bluesky", handle, password }));
      setPassword("");
      onDone(r.accounts);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="mt-1 grid gap-2 rounded-[14px] border border-[var(--line)] p-3">
      <p className="m-0 text-[13px] leading-snug text-stone-600">
        In Bluesky, open Settings, Privacy and security, App passwords, and add one called &ldquo;Creative Companion&rdquo;. Paste it here. It&apos;s
        used once to connect and never stored, and you can remove it in Bluesky any time.
      </p>
      <input className={field} value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="yourname.bsky.social" autoComplete="username" aria-label="Bluesky handle" />
      <input
        className={field}
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="xxxx-xxxx-xxxx-xxxx"
        autoComplete="off"
        aria-label="Bluesky app password"
      />
      {error && (
        <p role="alert" className="m-0 text-sm text-red-700">
          {error}
        </p>
      )}
      {/* As wide as the fields, so Connect lines up with their right edge. */}
      <span className="cc-actions w-full max-w-[280px]">
        <Button variant="quiet" onClick={onCancel}>
          Cancel
        </Button>
        <button type="submit" className="cc-b cc-b-sm cc-b-go" disabled={busy || !handle.trim() || !password.trim()}>
          {busy ? "Connecting…" : "Connect Bluesky"}
        </button>
      </span>
    </form>
  );
}
