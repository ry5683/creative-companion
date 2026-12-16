/**
 * Setup on Home (Ryan's design, 13 to 16 Dec): there are no setup screens.
 * Sign in, show him a shoot, and he asks two things on the real pieces:
 *
 * 1. "I wrote this headline before I knew you. How would you say it?"
 *    Say it my way opens a pop-up to speak or type; all three pieces are
 *    rewritten in your words (lib/yourWords.ts), then "Closer to how you
 *    would say it?" Sounds like me, or Not quite (puts all three back).
 * 2. "Where does your blog live?" Add my website matches the blog to your
 *    site's look (Creator; lib/site). No website skips it.
 *
 * Then "All set. Post first?" and Home carries on as always. Every step
 * can be skipped, and skipping leaves the plain version. Pure: what he
 * says and which buttons show; components/home/Setup.tsx does the rest.
 */
import { PLANS, type PlanId } from "./plans";
import type { OutputKind } from "./types";

/** Ryan (13 Dec): a shoot needs at least four photos. */
export const MIN_PHOTOS = 4;

/** Set once setup on Home is finished or skipped, so it never asks again in this browser. */
export const HOME_SETUP_KEY = "cc-home-setup";

/** What the first shoot makes: all three where the plan allows, else what it can. */
export function firstMake(plan: PlanId | null): OutputKind[] {
  const all: OutputKind[] = ["carousel", "blog", "reel"];
  return plan ? all.filter((k) => PLANS[plan].outputs.includes(k)) : all;
}

/** The words in the drop box, by how many photos are chosen so far. */
export function photosAsk(n: number): { title: string; line: string } {
  if (n === 0) return { title: "Drop the photos here", line: "Or choose them. Eight to twelve tells the whole story." };
  const more = MIN_PHOTOS - n;
  return {
    title: `${n} ${n === 1 ? "photo" : "photos"} so far`,
    line: `${more} more, please. I need at least ${MIN_PHOTOS} to find the story.`,
  };
}

export type SetupStep =
  | { is: "ask" }
  | { is: "rewriting" }
  | { is: "result" }
  | { is: "failed"; message: string }
  | { is: "putBack" }
  | { is: "site" }
  | { is: "siteSaved"; host: string }
  | { is: "done" };

export type SetupAction = "sayIt" | "notNow" | "likeMe" | "notQuite" | "retry" | "addSite" | "noSite" | "showPost";

export interface SetupLead {
  line: string;
  actions: { do: SetupAction; label: string; primary?: boolean }[];
  /** Keep his line up on a phone: he's asked something. */
  stay: boolean;
}

/** What he says and offers at each step. */
export function setupLead(step: SetupStep): SetupLead {
  switch (step.is) {
    case "ask":
      return {
        line: "I wrote this headline before I knew you. How would you say it?",
        actions: [
          { do: "sayIt", label: "Say it my way", primary: true },
          { do: "notNow", label: "Not now" },
        ],
        stay: true,
      };
    case "rewriting":
      return { line: "Rewriting all three, in your own words.", actions: [], stay: true };
    case "result":
      return {
        line: "Closer to how you would say it? I kept your own phrases. The more you show me, the closer I get.",
        actions: [
          { do: "likeMe", label: "Sounds like me", primary: true },
          { do: "notQuite", label: "Not quite" },
        ],
        stay: true,
      };
    case "failed":
      return {
        line: `${step.message} Your pieces are as they were.`,
        actions: [
          { do: "retry", label: "Try again", primary: true },
          { do: "notNow", label: "Not now" },
        ],
        stay: true,
      };
    case "putBack":
      return {
        line: "Put back as it was. Want to tell it another way?",
        actions: [
          { do: "sayIt", label: "Say it my way", primary: true },
          { do: "notNow", label: "Not now" },
        ],
        stay: true,
      };
    case "site":
      return {
        line: "Where does your blog live? I'll show the blog in your site's own look.",
        actions: [
          { do: "addSite", label: "Add my website", primary: true },
          { do: "noSite", label: "No website" },
        ],
        stay: true,
      };
    case "siteSaved":
      return {
        line: `That's your site. The blog now reads like a page of ${step.host}. All set. Post first?`,
        actions: [{ do: "showPost", label: "Show me the post", primary: true }],
        stay: true,
      };
    case "done":
      return {
        line: "All set. I found the story and made three pieces. Post first?",
        actions: [{ do: "showPost", label: "Show me the post", primary: true }],
        stay: true,
      };
  }
}

/** The step after the voice question is settled: the website, when it can be matched and isn't yet. */
export function afterVoice(siteNext: boolean): SetupStep {
  return siteNext ? { is: "site" } : { is: "done" };
}
