import { randomUUID } from "node:crypto";
import { sampleNames } from "@/lib/brandVoice";
import { forgetPastWork, savePastPosts, type PastPost } from "@/lib/pastWork";
import type { VoiceSample } from "@/lib/types";
import type { FictionalCreator } from "./creators";
import { promptFor, type JourneyRun } from "./measure";

/**
 * Examples of a creator's own writing in the draft request (lib/examples.ts):
 * are they shown, are they only that creator's, and are the names gone?
 *
 * Each creator's samples stand in for what the app reads from their
 * connected accounts and site. The mechanics run without a model; the real
 * model compares the voice with and without examples (voice.ts).
 */

/** Saves a creator's samples as if they had been read from their Instagram and blog. */
export async function samplesAsPastWork(run: JourneyRun): Promise<void> {
  const at = new Date().toISOString();
  const posts = (kind: "caption" | "blog"): PastPost[] =>
    run.fixture.samples
      .filter((s) => s.kind === kind)
      .map((s) => ({ id: randomUUID(), source: kind === "caption" ? "instagram" : "blog", kind, text: s.text, url: null, at }));
  await savePastPosts(run.creatorId, "instagram", posts("caption"));
  await savePastPosts(run.creatorId, "blog", posts("blog"));
}

/** Takes the samples away again, for the "without examples" half of a comparison. */
export async function forgetSamples(run: JourneyRun): Promise<void> {
  await forgetPastWork(run.creatorId);
}

export interface ExampleScore {
  creator: string;
  /** Examples shown with the caption and the blog post on the last shoot. */
  shown: { carousel: number; blog: number };
  /** Lines from another creator's samples found in this creator's requests. Must be none. */
  fromOthers: number;
  /** Names and years from the samples still in the examples. Must be none. */
  namesLeft: string[];
}

/** The examples part of a request, or "". */
function examplesPart(prompt: string): string {
  const start = prompt.indexOf("HOW THEY HAVE WRITTEN BEFORE");
  if (start < 0) return "";
  const end = prompt.indexOf("How to use these examples:", start);
  return prompt.slice(start, end < 0 ? undefined : end);
}

/** A few distinctive words from each sample, to spot it in another creator's request. */
function fingerprints(fixture: FictionalCreator): string[] {
  return fixture.samples.map((s) => s.text.replace(/\s+/g, " ").toLowerCase().slice(20, 60));
}

/** Runs after the journeys: every creator gets their samples as past work, then each request is checked. */
export async function scoreExamples(runs: JourneyRun[]): Promise<ExampleScore[]> {
  for (const run of runs) await samplesAsPastWork(run);
  const scores: ExampleScore[] = [];
  for (const run of runs) {
    const last = run.shootIds[run.shootIds.length - 1];
    const carousel = examplesPart(await promptFor(last, "carousel"));
    const blog = examplesPart(await promptFor(last, "blog"));
    const both = `${carousel}\n${blog}`.toLowerCase().replace(/\s+/g, " ");
    const others = runs.filter((r) => r !== run).flatMap((r) => fingerprints(r.fixture));
    const samples: VoiceSample[] = run.fixture.samples.map((s, i) => ({ id: String(i), ...s }));
    scores.push({
      creator: run.fixture.name,
      shown: { carousel: (carousel.match(/^EXAMPLE \d/gm) ?? []).length, blog: (blog.match(/^EXAMPLE \d/gm) ?? []).length },
      fromOthers: others.filter((f) => both.includes(f)).length,
      namesLeft: sampleNames(samples).filter((name) => new RegExp(`(?<![A-Za-z0-9])${name}(?![A-Za-z0-9])`).test(`${carousel}\n${blog}`)),
    });
  }
  return scores;
}
