"use client";

/*
 * The Replies page (/replies): comments and messages from connected accounts,
 * each with a drafted answer to approve.
 *
 * It reads and answers through /api/replies (lib/social/repliesServer.ts). An
 * account that can't be read shows its own red line here; connect it again in
 * Settings.
 */

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import { askUpgrade, usePlan } from "@/lib/planClient";
import { PLANS } from "@/lib/plans";
import { PLATFORM_NAMES } from "@/lib/social/accounts";
import { CATEGORY_NAMES, CATEGORY_ORDER, MAX_REPLY_CHARS, type InboxItem, type ReplyCategory } from "@/lib/social/inbox";
import type { RepliesView } from "@/lib/social/repliesServer";
import { OpenIcon, RepliesIcon } from "./icons";
import { BrandMark } from "./platformIcons";
import { Button, GrowingTextarea } from "./ui";

/**
 * Replies in your voice (/replies, Studio): comments and messages from the
 * connected accounts, people asking to book first, each with a reply
 * already written the way the person writes. Change it if you like, then
 * Send. Spam waits folded at the bottom.
 */

/** "5 min ago", "3 h ago", "Dec 2". */
function ago(iso: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** The answer, with when it came, so the page can say "5 min ago" without reading the clock while drawing. */
const stamp = (view: RepliesView) => ({ ...view, at: Date.now() });

const REDRAFTS: { hint: string; label: string }[] = [
  { hint: "shorter", label: "Shorter" },
  { hint: "warmer", label: "Warmer" },
  { hint: "formal", label: "More formal" },
  { hint: "again", label: "Another" },
];

export function ReplyInbox() {
  const plan = usePlan();
  const locked = !!plan && !PLANS[plan.plan].features.has("replies");
  const [view, setView] = useState<(RepliesView & { at: number }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  /** What the person has typed over a draft, by item. */
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [showDone, setShowDone] = useState(false);
  const [showSpam, setShowSpam] = useState(false);

  const load = useCallback(async (force = false) => {
    setChecking(true);
    try {
      const next = await api<RepliesView>(`/api/replies?refresh=1${force ? "&force=1" : ""}`);
      setView(stamp(next));
      setError(null);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!plan || locked) return;
    let alive = true;
    const tick = () => alive && void load();
    tick();
    // New comments arrive on their own; the server reads each platform at most every two minutes.
    const every = setInterval(tick, 120_000);
    return () => {
      alive = false;
      clearInterval(every);
    };
  }, [plan, locked, load]);

  async function act(item: InboxItem, body: Record<string, unknown>) {
    setBusy(item.key);
    setError(null);
    try {
      const next = await api<RepliesView>("/api/replies/item", jsonRequest("POST", { key: item.key, ...body }));
      setView(stamp(next));
      // A new draft replaces what was typed; a sent or skipped one has nothing left to edit.
      setEdits((all) => {
        const rest = { ...all };
        delete rest[item.key];
        return rest;
      });
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const header = (
    <header className="grid gap-1">
      <p className="cc-mono m-0">Replies in your voice</p>
      <h1 className="cc-h !m-0">Replies</h1>
    </header>
  );

  if (locked) {
    return (
      <div className="cc-rise grid gap-4">
        {header}
        <section className="cc-card">
          <h2>
            Answers written the way you write <span className="cc-mono !ml-auto">Studio</span>
          </h2>
          <p className="m-0 text-sm text-stone-600">
            Comments and messages from Instagram, Facebook, Threads, X and Bluesky in one place, with people asking to book at the top. Each one has a
            reply ready in your voice. Change a word or send it as it is.
          </p>
          <span>
            <Button variant="primary" onClick={() => askUpgrade({ plan: "studio", message: "Replies in your voice come with Studio." })}>
              Unlock Studio
            </Button>
          </span>
        </section>
      </div>
    );
  }

  const items = view?.items ?? [];
  const now = view?.at ?? 0;
  const waiting = items.filter((i) => i.status === "new" && i.category !== "spam");
  const spam = items.filter((i) => i.status === "new" && i.category === "spam");
  const done = items.filter((i) => i.status !== "new");
  const groups = CATEGORY_ORDER.filter((c) => c !== "spam")
    .map((c): [ReplyCategory, InboxItem[]] => [c, waiting.filter((i) => i.category === c)])
    .filter(([, list]) => list.length > 0);

  const card = (item: InboxItem) => {
    const text = edits[item.key] ?? item.draft;
    const limit = MAX_REPLY_CHARS[item.platform];
    const length = [...text].length;
    const working = busy === item.key;
    return (
      <li key={item.key} className="grid gap-2 border-t border-[var(--line)] py-3.5 first:border-t-0">
        <div className="flex flex-wrap items-center gap-2 fs-13.5">
          <BrandMark brand={item.platform} size={16} tooSmall="word" />
          <span className="font-semibold text-[var(--ink)]">{item.from.name}</span>
          {item.from.handle && item.from.handle !== item.from.name && <span className="text-[var(--ink-muted)]">{item.from.handle}</span>}
          <span className="cc-mono !fs-11">{item.kind === "message" ? "Message" : "Comment"}</span>
          <span className="ml-auto fs-12.5 text-[var(--ink-muted)]">{ago(item.at, now)}</span>
        </div>
        {item.post?.text && (
          <p className="m-0 line-clamp-1 fs-12.5 text-[var(--ink-muted)]">
            On your post: “{item.post.text}”
          </p>
        )}
        <blockquote className="m-0 border-l-2 border-[var(--line)] pl-3 fs-14.5 leading-snug text-[var(--ink)]">{item.text}</blockquote>
        {item.why && <p className="m-0 fs-12.5 text-[var(--ink-muted)]">{item.why}</p>}
        {item.status === "sent" ? (
          <p className="m-0 fs-14 text-stone-700">
            <span className="cc-mono !fs-11">You replied</span> {item.sent?.text}
            {item.sent?.url && (
              <a href={item.sent.url} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-1 fs-13 text-[var(--ink-muted)] underline">
                See it <OpenIcon className="h-3.5 w-3.5" />
              </a>
            )}
          </p>
        ) : item.status === "skipped" ? (
          <div className="flex items-center gap-2 fs-13 text-[var(--ink-muted)]">
            Put aside.
            <Button variant="quiet" disabled={working} onClick={() => void act(item, { action: "unskip" })}>
              Bring back
            </Button>
          </div>
        ) : (
          <>
            <label className="grid gap-1">
              <span className="sr-only">Your reply to {item.from.name}</span>
              <GrowingTextarea
                value={text}
                rows={2}
                maxLength={limit * 2}
                placeholder={item.category === "spam" ? "Nothing to answer. Skip it, or write a reply if it's real." : "Write your reply"}
                onChange={(e) => setEdits((all) => ({ ...all, [item.key]: e.target.value }))}
                className="w-full rounded-[12px] border border-[var(--field-edge)] bg-[var(--input-ground)] px-3 py-2 fs-14.5 leading-snug text-[var(--ink)]"
              />
              {length > limit * 0.8 && (
                <span className={`text-right fs-12 ${length > limit ? "text-red-700" : "text-[var(--ink-muted)]"}`}>
                  {length} / {limit}
                </span>
              )}
            </label>
            <div className="cc-actions">
              <Button variant="quiet" disabled={working} onClick={() => void act(item, { action: "skip" })}>
                Skip
              </Button>
              <Button variant="primary" disabled={working || !text.trim() || length > limit} onClick={() => void act(item, { action: "send", text })}>
                {working ? "Working…" : "Send"}
              </Button>
            </div>
              <span className="flex flex-wrap items-center gap-1 fs-12.5 text-[var(--ink-muted)]">
                <span className="mr-0.5">Rewrite:</span>
                {REDRAFTS.map((r) => (
                  <button
                    key={r.hint}
                    type="button"
                    disabled={working}
                    onClick={() => void act(item, { action: "redraft", hint: r.hint })}
                    className="min-h-8 rounded-full border border-[var(--line)] px-2.5 fs-12.5 text-[var(--ink)] hover:border-[var(--line-strong)] disabled:opacity-50"
                  >
                    {r.label}
                  </button>
                ))}
              </span>
          </>
        )}
      </li>
    );
  };

  const problems = (view?.platforms ?? []).filter((p) => p.problem);
  const nothingConnected = view && view.platforms.length === 0;

  return (
    <div className="cc-rise grid gap-4">
      {header}
      {view && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="m-0 fs-17 font-semibold text-[var(--ink)]">{view.headline}</p>
          {!nothingConnected && (
            <Button variant="quiet" className="ml-auto" disabled={checking} onClick={() => void load(true)}>
              {checking ? "Checking…" : "Check now"}
            </Button>
          )}
        </div>
      )}
      {error && (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      {!view && !error && <p className="cc-sub">Reading your comments and messages…</p>}

      {problems.map((p) => (
        <p key={p.platform} className="m-0 flex flex-wrap items-center gap-2 fs-13.5 text-red-700">
          <BrandMark brand={p.platform} size={16} tooSmall="hide" />
          {PLATFORM_NAMES[p.platform]} couldn&apos;t be read: {p.problem}{" "}
          <Link href="/settings#accounts" className="underline">
            Check it in Settings
          </Link>
        </p>
      ))}

      {nothingConnected && (
        <section className="cc-card">
          <h2>
            <RepliesIcon /> Connect an account first
          </h2>
          <p className="m-0 text-sm text-stone-600">
            Connect Instagram, Facebook, Threads, X or Bluesky and their comments and messages show up here, each with a reply ready in your voice.
          </p>
          <span>
            <Link href="/settings#accounts" className="cc-b cc-b-sm cc-b-go">
              Connect accounts
            </Link>
          </span>
        </section>
      )}

      {groups.map(([category, list]) => (
        <section key={category} className={`cc-card ${category === "lead" ? "!border-[var(--comp)]" : ""}`}>
          <h2>
            {CATEGORY_NAMES[category]} <span className="cc-mono !ml-auto">{list.length}</span>
          </h2>
          <ul className="m-0 list-none p-0">{list.map(card)}</ul>
        </section>
      ))}

      {view && !nothingConnected && waiting.length === 0 && (
        <section className="cc-card">
          <p className="m-0 text-sm text-stone-600">Nothing waiting on you. New comments and messages show up here with a reply ready.</p>
        </section>
      )}

      {spam.length > 0 && (
        <section className="cc-card">
          <button type="button" className="flex w-full items-center gap-2 text-left" aria-expanded={showSpam} onClick={() => setShowSpam((s) => !s)}>
            <h2 className="!m-0">
              {CATEGORY_NAMES.spam} <span className="cc-mono">{spam.length}</span>
            </h2>
            <span className="ml-auto fs-13 text-[var(--ink-muted)]">{showSpam ? "Hide" : "Show"}</span>
          </button>
          {showSpam && (
            <>
              <ul className="m-0 list-none p-0">{spam.map(card)}</ul>
              <span>
                <Button
                  variant="quiet"
                  disabled={!!busy}
                  onClick={async () => {
                    for (const item of spam) await act(item, { action: "skip" });
                  }}
                >
                  Skip all of these
                </Button>
              </span>
            </>
          )}
        </section>
      )}

      {done.length > 0 && (
        <section className="cc-card">
          <button type="button" className="flex w-full items-center gap-2 text-left" aria-expanded={showDone} onClick={() => setShowDone((s) => !s)}>
            <h2 className="!m-0">
              Answered and put aside <span className="cc-mono">{done.length}</span>
            </h2>
            <span className="ml-auto fs-13 text-[var(--ink-muted)]">{showDone ? "Hide" : "Show"}</span>
          </button>
          {showDone && <ul className="m-0 list-none p-0">{done.map(card)}</ul>}
        </section>
      )}

      {view && view.unsupported.length > 0 && (
        <p className="m-0 fs-12.5 text-[var(--ink-muted)]">
          {view.unsupported.map((p) => PLATFORM_NAMES[p]).join(" and ")} {view.unsupported.length === 1 ? "doesn't" : "don't"} let apps read comments or
          messages, so answer there in the app itself.
        </p>
      )}
      {view && !nothingConnected && (
        <p className="m-0 fs-12.5 text-[var(--ink-muted)]">
          Nothing is sent until you press Send. When you change a reply before sending, I remember how you put it and write the next ones closer to that.
        </p>
      )}
    </div>
  );
}
