"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { dollars } from "@/lib/admin/costs";
import type { Board } from "@/lib/admin/board";
import { SideSections } from "../SideSections";
import { SetupNote, Stat, StatGrid } from "./AdminParts";
import { FeedbackSection } from "./FeedbackSection";
import { InvitesSection } from "./InvitesSection";
import { PeopleSection } from "./PeopleSection";
import { RevenueSection } from "./RevenueSection";
import { SecuritySection } from "./SecuritySection";
import { SetupSection } from "./SetupSection";
import { UsageSection } from "./UsageSection";

/**
 * The founder's admin board (/admin): everything about who uses Creative
 * Companion and how, in side-by-side sections. Only the founder's account
 * gets data: the server and the database both check (lib/admin/server.ts).
 * Counts only, never anyone's shoots, photos or posts.
 */

const PERIODS = [7, 28, 90] as const;

export function AdminBoard() {
  const [days, setDays] = useState<(typeof PERIODS)[number]>(28);
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState<number | null>(null);
  const onOpenCount = useCallback((open: number) => setFeedbackOpen(Math.max(0, open)), []);
  const [waiting, setWaiting] = useState<number | null>(null);
  const onWaiting = useCallback((count: number) => setWaiting(count), []);
  const [unseen, setUnseen] = useState<number | null>(null);
  const onUnseen = useCallback((count: number) => setUnseen(count), []);
  // Bumped after a change on the board (such as Make tester), to read the people again.
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let live = true;
    api<{ board: Board }>(`/api/admin/board?days=${days}`)
      .then((r) => {
        if (!live) return;
        setBoard(r.board);
        setFeedbackOpen(r.board.feedbackOpen);
        setError(null);
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [days, version]);

  return (
    // One column that may shrink: a plain grid grows to its widest child (the side-scrolling tabs), wider than a phone.
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <header className="grid gap-2">
        <h1 className="cc-h">Admin</h1>
        <p className="cc-sub">
          Who uses Creative Companion, on which plan, what they use and what it costs. Only you can see this, and it never shows anyone&apos;s
          shoots, photos or posts.
        </p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Period">
          {PERIODS.map((p) => (
            <button key={p} type="button" className={`cc-b cc-b-sm ${p === days ? "cc-b-pri" : "cc-b-ghost"}`} aria-pressed={p === days} onClick={() => setDays(p)}>
              Last {p} days
            </button>
          ))}
        </div>
      </header>

      {board?.sample && (
        <SetupNote>
          This is a made-up sample: there are no accounts on this computer. On the live site the board shows your real people once it&apos;s set
          up (docs/admin-board.md).
        </SetupNote>
      )}

      {error && (
        <p role="alert" className="m-0 cc-rise text-[var(--danger)]">
          {error}
        </p>
      )}

      {/* Setup reads none of the board's tables, so it's here even while the board itself can't load. */}
      {error && !board && (
        <section className="cc-rise grid gap-3" aria-labelledby="admin-setup-title">
          <h2 id="admin-setup-title" className="m-0 cc-h">
            Setup
          </h2>
          <SetupSection />
        </section>
      )}

      {board && (
        <div className="cc-loaded">
          <SideSections
            label="Admin sections"
            sections={[
              { id: "overview", title: "Overview", content: <Overview board={board} feedbackOpen={feedbackOpen ?? board.feedbackOpen} /> },
              { id: "people", title: "People", content: <PeopleSection people={board.people} onChanged={reload} /> },
              { id: "revenue", title: "Revenue", content: <RevenueSection days={board.days} aiCost={board.overview.aiCost} /> },
              { id: "usage", title: "Usage", content: <UsageSection board={board} /> },
              { id: "invites", title: waiting ? `Invites (${waiting})` : "Invites", content: <InvitesSection onWaiting={onWaiting} /> },
              { id: "security", title: unseen ? `Security (${unseen})` : "Security", content: <SecuritySection onUnseen={onUnseen} /> },
              {
                id: "feedback",
                title: feedbackOpen ? `Feedback (${feedbackOpen})` : "Feedback",
                content: <FeedbackSection onOpenCount={onOpenCount} />,
              },
              { id: "setup", title: "Setup", content: <SetupSection /> },
            ]}
          />
        </div>
      )}
    </div>
  );
}

function Overview({ board, feedbackOpen }: { board: Board; feedbackOpen: number }) {
  const o = board.overview;
  const p = o.plans;
  const margin = o.expectedMonthly - (o.aiCost * 30) / Math.max(1, board.days);
  return (
    <div className="grid gap-4">
      <StatGrid>
        <Stat label="People" value={o.people} detail={p.none ? `${p.none} invited but haven't opened the app yet` : "Everyone with an account"} />
        <Stat label="Active" value={o.active.week} detail={`this week · ${o.active.today} today · ${o.active.month} in 30 days`} />
        <Stat label="Paying" value={p.paid} detail={`${p.creator} Creator · ${p.studio} Studio`} />
        <Stat label="Expected a month" value={dollars(o.expectedMonthly)} detail="From plan prices. The Revenue section has Stripe's real numbers." />
      </StatGrid>
      <StatGrid>
        <Stat label="Free trial" value={p.trial} detail="Studio for 14 days, then Free unless they pick a plan" />
        <Stat label="Free plan" value={p.free} detail="After the trial, or never started one" />
        <Stat label="Testers" value={p.tester} detail={p.gift ? `and ${p.gift} with a gifted plan` : "Studio with a bigger allowance"} />
        <Stat label="Feedback to read" value={feedbackOpen} detail="In the Feedback section" />
      </StatGrid>
      <StatGrid>
        <Stat label={`AI requests, ${board.days} days`} value={o.aiCalls.toLocaleString("en-US")} detail={o.aiFailed ? `${o.aiFailed} failed (they still count)` : "None failed"} />
        <Stat label={`AI cost, ${board.days} days`} value={dollars(o.aiCost)} detail="Estimated from tokens (lib/admin/costs.ts)" />
        <Stat
          label="Left after AI, a month"
          value={dollars(margin)}
          tone={margin < 0 ? "warn" : undefined}
          detail="Expected a month minus AI cost scaled to 30 days. Before Stripe's fees."
        />
        <Stat
          label="Site AI limit today"
          value={o.siteLimit ? `${o.siteUsedToday} of ${o.siteLimit}` : String(o.siteUsedToday)}
          tone={o.siteLimit && o.siteUsedToday >= o.siteLimit * 0.8 ? "warn" : undefined}
          detail="Everyone together, last 24 hours. Raise it in ai_limits."
        />
      </StatGrid>
    </div>
  );
}
