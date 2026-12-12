"use client";

import { useEffect, useMemo, useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import { setTips, type Tip } from "@/lib/companion/tips";
import type { Project } from "@/lib/types";
import type { ToneOffer } from "@/lib/tones";
import type { WorkspaceActions } from "../Workspace";
import type { OutputKind } from "../sections";

/** Where a shoot's tone offers live in the tips store. */
export function toneTipSource(projectId: string | undefined): string {
  return `tones:${projectId ?? ""}`;
}

const BUTTON: Record<string, string> = { story: "Tell it as a story", lens: "Write it from behind the lens" };

/**
 * How long a draft is on screen before he brings an offer up himself: time to
 * read it first. Until then the offer waits in his list (tap him to see it),
 * and approving before then means he never interrupts at all.
 */
const READ_FIRST_MS = 20_000;

/**
 * The tones he offers on a shoot (lib/tones): at most two, one per open
 * draft, shown for the draft on screen. Yes rewrites that draft in the tone
 * (as a change for this draft only); Not now rests it.
 */
export function useToneTips(project: Project | null, kind: OutputKind, actions: Pick<WorkspaceActions, "run" | "busy">): void {
  const projectId = project?.id;
  const source = toneTipSource(projectId);
  // Asked again when a draft is written, approved or reopened.
  const openKinds = project ? (["carousel", "blog", "reel"] as const).filter((k) => project[k] && !project[k]!.approved).join(",") : "";
  const [offers, setOffers] = useState<ToneOffer[]>([]);

  useEffect(() => {
    if (!projectId || !openKinds) return;
    let off = false;
    api<{ offers: ToneOffer[] }>(`/api/projects/${projectId}/tones`)
      .then((r) => !off && setOffers(r.offers))
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [projectId, openKinds]);

  const shown = useMemo(() => (openKinds ? offers.filter((o) => o.kind === kind && openKinds.split(",").includes(o.kind)) : []), [offers, kind, openKinds]);
  const busy = actions.busy !== null;
  const run = actions.run;

  // Which draft has been on screen long enough to read; reset when you move to another.
  const [readKind, setReadKind] = useState<string | null>(null);
  const showing = shown.length > 0 ? kind : null;
  useEffect(() => {
    if (!showing) return;
    const timer = window.setTimeout(() => setReadKind(showing), READ_FIRST_MS);
    return () => window.clearTimeout(timer);
  }, [showing, projectId]);
  const settled = showing !== null && readKind === showing;

  useEffect(() => {
    if (!projectId) return;
    // The answer is saved before anything changes on screen; if it can't be,
    // the offer stays and the error shows like any other on the shoot.
    const answer = (o: ToneOffer, said: "yes" | "no", then?: () => Promise<{ project: Project }>) =>
      run(said === "yes" ? `revise:${o.kind}` : `tone:${o.tone}`, async () => {
        const saved = await api<{ project: Project }>(`/api/projects/${projectId}/tones`, jsonRequest("POST", { tone: o.tone, kind: o.kind, answer: said }));
        setOffers((list) => list.filter((x) => x.tone !== o.tone));
        return then ? then() : saved;
      });
    const tips: Tip[] = shown.map((o) => ({
      id: `tone:${o.tone}:${o.kind}`,
      title: `Want to try it ${o.verb}?`,
      text: o.why ?? "I think this one could land better that way. Same facts, just how it sounds.",
      at: `[data-tip-spot="${o.kind}"]`,
      notFix: true,
      actions: [
        {
          label: BUTTON[o.tone] ?? `Make it ${o.verb}`,
          primary: true,
          // Not a fix: the rewrite takes a while and could fail, so no "Fixed." here.
          notFix: true,
          // Yes leaves the tone's instruction on the draft (server side), then it's rewritten that way.
          run: () => void answer(o, "yes", () => api<{ project: Project }>(`/api/projects/${projectId}/revise`, jsonRequest("POST", { kind: o.kind, wordsOnly: true }))),
        },
      ],
      onQuiet: (how) => {
        if (how === "notnow") void answer(o, "no");
      },
    }));
    // While a draft is being rewritten, offers about it wait. He brings one up only once you've had time to read the draft.
    setTips(source, busy ? [] : tips, { announce: !busy && settled });
  }, [shown, busy, source, projectId, run, settled]);

  // Leaving the shoot: nothing left to offer.
  useEffect(() => () => setTips(source, []), [source]);
}
