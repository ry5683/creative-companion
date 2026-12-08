"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { bornSoon } from "@/lib/companion/born";
import { checkParts, FAMILY_NAMES, undoChange } from "@/lib/companion/checks";
import { companionReact, companionSay } from "@/lib/companion/store";
import { entriesFor, isMuted, SESSION, setMuted, updateEntry, useSuggestionLog, type Entry, type LogKind, type Outcome } from "@/lib/companion/suggestions";
import { readContext } from "@/lib/companion/readContext";
import { closeTips, quiet, spotlight, unquiet } from "@/lib/companion/tips";
import type { Project } from "@/lib/types";
import type { WorkspaceActions } from "../Workspace";
import { Badge, Button } from "../ui";
import { usePresence } from "../usePresence";
import { draftSpot, draftText, draftTipSource } from "./useDraftTips";

/**
 * The suggestions log on a shoot: everything the companion suggested and what
 * became of it, with Undo or Use it while the draft is not yet approved
 * (data in lib/companion/suggestions.ts).
 */

const OUTCOME: Record<Outcome, [string, "confirmed" | "neutral" | "yours"]> = {
  shown: ["Waiting", "yours"],
  applied: ["You used it", "confirmed"],
  notnow: ["Not now", "neutral"],
  shooed: ["Shooed", "neutral"],
  undone: ["Undone", "neutral"],
  used: ["Used later", "confirmed"],
  learned: ["Added to your words", "confirmed"],
};

const DRAFT_NAME: Record<LogKind, string> = { carousel: "Post", blog: "Blog post", reel: "Reel" };

function when(ms: number): string {
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  const date = new Date(ms);
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : date.toLocaleDateString([], { month: "short", day: "numeric" });
}

/** How many suggestions he has made on a shoot, for the link that opens the log. */
export function useSuggestionCount(projectId: string): number {
  useSuggestionLog();
  return entriesFor(projectId).length;
}

/**
 * What he suggested on this shoot, by draft, newest first. Changed your
 * mind, or was he wrong? Undo what he changed or use what you passed on,
 * until the draft is approved, and tell him to stop suggesting that kind of
 * thing (or to suggest it again).
 */
export function SuggestionsLog({
  open,
  onClose,
  project,
  edit,
  latest,
  onShow,
  busy = false,
  name = "your companion",
}: {
  open: boolean;
  onClose: () => void;
  project: Project;
  edit: WorkspaceActions["edit"];
  latest: { current: Project | null };
  /** Shows the draft a change was made in. */
  onShow: (kind: LogKind) => void;
  /** A draft is being written: changing its text now would race the new one. */
  busy?: boolean;
  name?: string;
}) {
  const presence = usePresence(open, 280);
  useSuggestionLog();
  const box = useRef<HTMLDivElement>(null);

  // Focus moves into the log, stays there while it's open, and goes back to what opened it.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const focusables = () =>
      [...(box.current?.querySelectorAll<HTMLElement>("button:not([disabled]), [href], [tabindex]:not([tabindex='-1'])") ?? [])].filter((el) => el.offsetParent !== null);
    const first = setTimeout(() => (box.current?.querySelector<HTMLElement>("h2") ?? focusables()[0])?.focus(), 0);
    const onTab = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const list = focusables();
      if (!list.length) return;
      const at = list.indexOf(document.activeElement as HTMLElement);
      if (event.shiftKey && at <= 0) {
        event.preventDefault();
        list[list.length - 1].focus();
      } else if (!event.shiftKey && (at === -1 || at === list.length - 1)) {
        event.preventDefault();
        list[0].focus();
      }
    };
    document.addEventListener("keydown", onTab);
    return () => {
      clearTimeout(first);
      document.removeEventListener("keydown", onTab);
      opener?.focus?.();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // His bubble and spotlight step back while the log is open.
    closeTips();
    spotlight(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!presence.mounted) return null;
  const leaving = presence.leaving;
  // Newest news first: what you just did sits at the top.
  const entries = entriesFor(project.id).sort((a, b) => (b.when ?? b.at) - (a.when ?? a.at));
  const groups = (["carousel", "blog", "reel"] as const)
    .map((kind) => ({ kind, list: entries.filter((e) => e.kind === kind) }))
    .filter((g) => g.list.length);
  const source = draftTipSource(project.id);

  /** Burned-in captions are a setting, not words: undo and use just turn them off and on. */
  const setCaptions = (entry: Entry, on: boolean) => {
    edit({ reel: { captions: on } }, (p) => {
      if (p.reel) {
        p.reel.captions = on;
        p.reel.approved = false;
      }
    });
    (on ? unquiet : quiet)(source, `${entry.kind}:${entry.id}`);
    updateEntry(project.id, entry.k, { out: on ? "used" : "undone" });
    onShow(entry.kind);
    bornSoon(draftSpot(entry.kind));
    companionReact(on ? "nod" : "sad");
    companionSay(on ? "Done. Noted for next time." : "Undone. Sorry about that.", 1800);
  };

  const undo = (entry: Entry) => {
    if (entry.id === "captions") return setCaptions(entry, false);
    const now = latest.current ? draftText(latest.current, entry.kind) : null;
    const back = now && entry.before != null && entry.after != null ? undoChange(now.text, entry.before, entry.after) : null;
    if (!now || back === null) {
      companionSay("I can't find that change any more. It was edited since.", 2400);
      return;
    }
    now.save(back, edit);
    // So it doesn't come straight back this visit.
    quiet(source, `${entry.kind}:${entry.id}`);
    updateEntry(project.id, entry.k, { out: "undone" });
    onShow(entry.kind);
    bornSoon(draftSpot(entry.kind));
    companionReact("sad");
    companionSay("Undone. Sorry about that.", 1800);
  };

  const applyAfterAll = (entry: Entry) => {
    if (entry.id === "captions") {
      // Only if there's still a voiceover to caption.
      if (!latest.current?.reel?.shots.some((shot) => shot.voiceover.trim())) {
        companionSay("That one doesn't apply any more.", 1800);
        return;
      }
      return setCaptions(entry, true);
    }
    const now = latest.current ? draftText(latest.current, entry.kind) : null;
    const check = now ? checkParts(now.text, now.options, readContext(latest.current)).find((c) => c.id === entry.id) : null;
    unquiet(source, `${entry.kind}:${entry.id}`);
    if (!now || !check) {
      companionSay("That one doesn't apply any more.", 1800);
      return;
    }
    const after = check.fix(now.text);
    now.save(after, edit);
    updateEntry(project.id, entry.k, { out: "used", before: now.text, after });
    onShow(entry.kind);
    bornSoon(draftSpot(entry.kind));
    companionReact("nod");
    companionSay("Done. Noted for next time.", 1800);
  };

  const mute = (fam: string, on: boolean) => {
    setMuted(fam, on);
    companionReact(on ? "nod" : "bounce");
    companionSay(on ? "Got it. I won't suggest that again." : "Okay, I'll suggest it again when it fits.", 2000);
  };

  // On the body: a moving section above would otherwise hold a fixed box inside it.
  return createPortal(
    <div
      className={`fixed inset-0 bottom-[var(--cc-below-screen)] z-[70] flex items-end justify-center p-4 sm:items-center ${leaving ? "pointer-events-none" : ""}`}
      role={leaving ? undefined : "dialog"}
      aria-modal={leaving ? undefined : true}
      aria-labelledby="sg-title"
    >
      <button
        type="button"
        aria-label="Close"
        className={`absolute inset-0 bg-black/30 ${leaving ? "cc-shade-out" : "cc-shade-in"}`}
        onClick={onClose}
      />
      <div
        ref={box}
        className={`${leaving ? "cc-sink" : "cc-rise"} relative flex max-h-[85dvh] w-full max-w-lg flex-col rounded-2xl bg-surface shadow-[var(--shadow-float)]`}
      >
        <div className="p-4 pb-2 sm:p-5 sm:pb-2">
          <h2 id="sg-title" tabIndex={-1} className="text-base font-semibold text-stone-900 outline-none">
            What {name} suggested on {project.name || "this shoot"}
          </h2>
          <p className="mt-1 text-sm text-stone-600">
            Changed your mind, or was he wrong? Fix it here and he learns from it. Drafts you’ve approved are locked.
          </p>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-2 sm:px-5">
          {!groups.length && <p className="py-3 text-sm text-stone-500">Nothing yet. Every suggestion he makes on this shoot shows up here.</p>}
          {groups.map(({ kind, list }) => {
            const approved = !!project[kind]?.approved;
            return (
              <section key={kind} className="py-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-stone-900">
                  {DRAFT_NAME[kind]}
                  {approved && <Badge tone="confirmed">Approved</Badge>}
                </h3>
                <ul className="mt-2 divide-y divide-stone-200">
                  {list.map((entry) => {
                    const [label, tone] = OUTCOME[entry.out];
                    const live = entry.sess === SESSION;
                    const locked = approved && live;
                    const muted = isMuted(entry.fam);
                    const family = FAMILY_NAMES[entry.fam] ?? entry.fam;
                    return (
                      <li key={entry.k} className="space-y-1.5 py-2.5" data-sg-entry={entry.k}>
                        <div className="flex flex-wrap items-baseline gap-2">
                          <Badge tone={tone}>{label}</Badge>
                          <b className="text-sm font-medium text-stone-900">{entry.say}</b>
                          <span className="ml-auto font-mono text-xs text-stone-500">{when(entry.when ?? entry.at)}</span>
                        </div>
                        <p className="text-sm text-stone-600">{entry.text}</p>
                        {(entry.out === "applied" || entry.out === "used") && entry.before && entry.before !== entry.after && (
                          <p className="rounded-md bg-stone-100 px-2 py-1 text-xs text-stone-600">
                            <span className="mr-1.5 font-semibold text-stone-500">Before</span>
                            {entry.before.length > 160 ? `${entry.before.slice(0, 157)}…` : entry.before}
                          </p>
                        )}
                        {locked ? (
                          <p className="text-xs text-stone-500">Approved, so the text is locked. You can still tell him whether to suggest this again.</p>
                        ) : (
                          !live && <p className="text-xs text-stone-500">From an earlier review of this shoot.</p>
                        )}
                        <div className="flex flex-wrap gap-2 pt-0.5">
                          {live && !locked && (entry.out === "applied" || entry.out === "used") && (
                            <Button className="min-h-9 px-3 text-sm" disabled={busy} title={busy ? "Wait until the draft is written" : undefined} onClick={() => undo(entry)}>
                              Undo it
                            </Button>
                          )}
                          {live && !locked && (entry.out === "notnow" || entry.out === "shooed" || entry.out === "undone") && (
                            <Button className="min-h-9 px-3 text-sm" disabled={busy} title={busy ? "Wait until the draft is written" : undefined} onClick={() => applyAfterAll(entry)}>
                              Use it after all
                            </Button>
                          )}
                          <Button variant="quiet" className="min-h-9 px-3 text-sm" title={family} onClick={() => mute(entry.fam, !muted)}>
                            {muted ? "Suggest this again" : "Stop suggesting this"}
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
        <div className="flex justify-end gap-2 border-t border-stone-200 p-4 sm:px-5">
          <Button variant="quiet" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
