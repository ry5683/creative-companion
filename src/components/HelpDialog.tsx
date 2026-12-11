"use client";

import { useEffect, type ReactNode } from "react";
import { DockIconChoice } from "./DockIcon";
import { TourIcon } from "./icons";
import { Button } from "./ui";
import { usePresence } from "./usePresence";
import { WALKTHROUGH_EVENT } from "./Walkthrough";
import { Named } from "./Named";

/**
 * Help, open whenever it's wanted: a short guide to each part of the app,
 * one topic at a time. The guided tour has its own item in the account menu,
 * and a large tile at the top here as well. The screens themselves stay
 * simple; the explaining lives here.
 */

type Topic = { title: string; body: ReactNode };

const TOPICS: Topic[] = [
  {
    title: "Start a shoot",
    body: (
      <p>
        Export from Lightroom or DaVinci Resolve and the shoot shows up on Home by itself. To start one in the browser, press New shoot, add
        your photos, pick what to make and write a line about the day. Each shoot keeps its own photos, notes and posts.
      </p>
    ),
  },
  {
    title: "Add your photos",
    body: (
      <>
        <p>Drag photos onto the shoot, or press Add photos. 5 to 10 finished photos that cover the whole day work best.</p>
        <p>Editing in Lightroom Classic? Your picks can arrive by themselves. See Connect Lightroom Classic below.</p>
      </>
    ),
  },
  {
    title: "Say who is in them, and a line about the day",
    body: (
      <p>
        Open Photos and notes. Under each photo, say who is in it so the posts name people correctly. Then type or say a few notes:
        the venue, a moment you loved. Press Done when you’re finished.
      </p>
    ),
  },
  {
    title: "Your work or a client's",
    body: (
      <>
        <p>On New shoot, say whether the shoot is your own work or for a client.</p>
        <p>
          For your own work, posts are written as you, in your voice. For a client, they&apos;re still written as you and mention the
          client naturally, like a post on your page about their wedding. With Studio, pick In their voice and posts are written as the
          client, for their own accounts, in a voice learned just for them. Teach that voice on Teach me: pick whose voice at the top
          first.
        </p>
      </>
    ),
  },
  {
    title: "Write and check your posts",
    body: (
      <>
        <p>Press Write my posts. In about a minute you get a social post and a blog post.</p>
        <p>
          Read each one. Press Approve (A), or Change (C) and say what. Skip for now (S) leaves it for later. Every note you give teaches it your
          style for next time.
        </p>
      </>
    ),
  },
  {
    title: "Post from your phone",
    body: (
      <p>
        Once a post or TikTok is approved, pick where it’s going (an Instagram post or story, TikTok, X and so on) and scan the QR
        code with your phone’s camera. Your phone opens on that app: one tap copies the caption and hands it the photos. If the app
        isn’t on your phone, it shows you where to get it.
      </p>
    ),
  },
  {
    title: "Connect Lightroom Classic",
    body: (
      <>
        <p>Once the Creative Companion plug-in is added to Lightroom Classic:</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            In Lightroom, choose File &gt; Plug-in Extras &gt; Creative Companion &gt; Sign in, the first time only. Type the code from Settings &gt; Export
            from &gt; Connect (no email to wait for), or your email to get a code by email.
          </li>
          <li>Choose Start session, and pick the shoot you’re editing.</li>
          <li>
            Edit as usual. When you like a photo, press <kbd>P</kbd> to flag it, or give it 4 or 5 stars. A copy appears in the
            shoot here, up to 12 per shoot.
          </li>
          <li>Choose Stop session when you’re done.</li>
        </ol>
        <p>While it’s running, the shoot says Connected to Lightroom. If it doesn’t, start the session again.</p>
        <p>Only Lightroom Classic works. The newer, cloud Lightroom doesn’t support plug-ins.</p>
      </>
    ),
  },
  {
    title: "Send a DaVinci Resolve timeline",
    body: (
      <>
        <p>In DaVinci Resolve Studio, choose Workspace &gt; Scripts &gt; Creative Companion. Sign in the first time, pick the shoot, then press Send this timeline.</p>
        <p>Stills from your clips and your marker notes arrive in the shoot, which then says Added from DaVinci Resolve. The video itself is never sent.</p>
      </>
    ),
  },
  {
    title: "Talk to it",
    body: (
      <p>
        <Named text="Tap your tab at the bottom (it’s the mic) to say what you’d press or type: “looks good”, “make it shorter”, or who is in a photo." youOnly />
        It can answer out loud too; turn that on or off with Answer out loud in Settings.
      </p>
    ),
  },
  {
    title: "Teach it your style",
    body: (
      <p>
        Teach me, in the account menu, is the one place to show it how you write. Paste a few posts you&apos;re proud of, or tap
        Talk to me and just talk. The habits it has picked up from your edits are listed there too, and you can add, change or
        remove any of them.
      </p>
    ),
  },
  {
    title: "Your privacy",
    body: (
      <p>
        Only what you export is sent, and nothing posts until you approve it. The details are on the{" "}
        <a href="/privacy" className="underline underline-offset-2">
          privacy page
        </a>
        .
      </p>
    ),
  },
  {
    title: "Keep it in your Dock",
    body: (
      <>
        <p>Open Creative Companion in its own window, with its own icon in your Dock.</p>
        <p>First, choose your icon:</p>
        <DockIconChoice />
        <p>Then add it:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>In Safari, choose File &gt; Add to Dock, then Add.</li>
          <li>In Chrome, choose the install icon at the right of the address bar, then Install.</li>
        </ul>
        <p>
          To change the icon later, remove the app from your Dock, choose again here, and add it again. It’s the same app as in your
          browser, and it updates by itself.
        </p>
      </>
    ),
  },
];

/**
 * `onFeedback`, when given, adds "Still stuck?" with a way to send
 * feedback (only once notes can reach the founder, see AccountBar).
 */
export function HelpDialog({ open, onClose, onFeedback }: { open: boolean; onClose: () => void; onFeedback?: () => void }) {
  const presence = usePresence(open, 280);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!presence.mounted) return null;
  const leaving = presence.leaving;
  const startTour = () => {
    onClose();
    window.dispatchEvent(new Event(WALKTHROUGH_EVENT));
  };
  return (
    <div
      className={`fixed inset-0 bottom-[var(--cc-below-screen)] z-[55] flex items-end justify-center p-4 sm:items-center ${leaving ? "pointer-events-none" : ""}`}
      role={leaving ? undefined : "dialog"}
      aria-modal={leaving ? undefined : true}
      aria-labelledby="help-title"
    >
      <button
        type="button"
        aria-label="Close"
        className={`absolute inset-0 bg-black/30 ${leaving ? "cc-shade-out" : "cc-shade-in"}`}
        onClick={onClose}
      />
      <div
        className={`${leaving ? "cc-sink" : "cc-rise"} relative flex max-h-[85dvh] w-full max-w-md flex-col rounded-2xl bg-surface shadow-[var(--shadow-float)]`}
      >
        <div className="p-4 pb-2 sm:p-5 sm:pb-2">
          <h2 id="help-title" className="text-base font-semibold text-stone-900">
            Help
          </h2>
          <p className="mt-1 text-sm text-stone-600">New here? The tour is the quickest way in. Or pick a topic below.</p>
          {/* The tour, as one big obvious tile: what it is, how long it takes, and an arrow that says it goes somewhere. */}
          <button
            type="button"
            onClick={startTour}
            className="group mt-3 flex w-full items-center gap-3 rounded-xl border border-[color-mix(in_srgb,var(--comp)_45%,var(--line))] bg-[color-mix(in_srgb,var(--comp)_10%,var(--surface-color))] p-3 text-left transition-colors hover:bg-[color-mix(in_srgb,var(--comp)_18%,var(--surface-color))] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--comp-strong)]"
          >
            <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[var(--peri)] text-[var(--on-peri)]">
              <TourIcon className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-stone-900">Take the guided tour</span>
              <span className="block fs-13 text-stone-600">Your companion flies you through every part of the app, and you tap the real buttons, so you learn the way to each page.</span>
            </span>
            <span aria-hidden className="text-lg text-stone-600 transition-transform group-hover:translate-x-0.5">
              →
            </span>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-5">
          <h3 className="mb-1 mt-2 text-xs font-semibold uppercase tracking-wide text-stone-600">Topics</h3>
          <ul className="divide-y divide-stone-200">
            {TOPICS.map((topic) => (
              <li key={topic.title}>
                <details className="group py-1">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg py-2 text-sm font-medium text-stone-900 hover:text-violet-700">
                    {topic.title}
                    <span aria-hidden className="text-stone-500 transition-transform group-open:rotate-90">
                      ›
                    </span>
                  </summary>
                  <div className="space-y-2 pb-3 text-sm text-stone-600">{topic.body}</div>
                </details>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-stone-200 p-4 sm:px-5">
          {onFeedback && (
            <>
              <span className="mr-auto text-sm text-stone-600">Still stuck?</span>
              <Button
                variant="quiet"
                onClick={() => {
                  onClose();
                  onFeedback();
                }}
              >
                Send feedback
              </Button>
            </>
          )}
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
