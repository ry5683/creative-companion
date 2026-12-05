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

  useEffect(() => {
    if (!projectId) return;
    const answer = (o: ToneOffer, said: "yes" | "no") => {
      setOffers((list) => list.filter((x) => x.tone !== o.tone));
      return api(`/api/projects/${projectId}/tones`, jsonRequest("POST", { tone: o.tone, kind: o.kind, answer: said })).catch(() => undefined);
    };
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
          run: () => {
            void answer(o, "yes");
            const instruction = TONE_ASK[o.tone] ?? `Make it ${o.verb}.`;
            void run(`revise:${o.kind}`, async () => {
              await api(`/api/projects/${projectId}/feedback`, jsonRequest("POST", { kind: o.kind, component: "writing", verdict: "reject", text: instruction, scope: "draft" }));
              return api<{ project: Project }>(`/api/projects/${projectId}/revise`, jsonRequest("POST", { kind: o.kind }));
            });
          },
        },
      ],
      onQuiet: (how) => {
        if (how === "notnow") void answer(o, "no");
      },
    }));
    // While a draft is being rewritten, offers about it wait.
    setTips(source, busy ? [] : tips, { announce: !busy });
  }, [shown, busy, source, projectId, run]);

  // Leaving the shoot: nothing left to offer.
  useEffect(() => () => setTips(source, []), [source]);
}

/** What the rewrite is asked for, in the creator's own kind of words (kept as this draft's instruction). */
const TONE_ASK: Record<string, string> = {
  punchier: "Make it punchier: shorter sentences, a stronger first line, less filler.",
  warmer: "Make it warmer: more feeling for the people in it.",
  story: "Tell it as a story, starting in a moment from the day.",
  playful: "Make it more playful and lighter, with a touch of humor.",
  lens: "Write it from behind the lens: what I saw and chose while shooting.",
  understated: "Make it understated: calm and simple, no hype, no exclamation marks.",
};
