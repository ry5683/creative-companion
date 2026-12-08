import { randomInt } from "node:crypto";
import type { AIProvider, AIUsage } from "@/lib/ai/provider";
import { applyBrandVoicePatch, extractProfile } from "@/lib/brandVoice";
import { carouselToText } from "@/lib/drafts";
import { generateDraft } from "@/lib/service";
import { getProject } from "@/lib/store";
import type { FictionalCreator } from "./creators";
import { forgetSamples, samplesAsPastWork } from "./examples";
import type { JourneyRun } from "./measure";

/**
 * The real-model half of the study: does a draft sound like its creator?
 *
 * For each creator, after their journey: build and approve a brand voice from
 * their three samples, write the last shoot's caption with the real model, then
 * - check the rules a program can check (emojis, lowercase, banned words), and
 * - ask the model, blind, which of the three creators wrote it, given only
 *   their samples, labeled in a shuffled order.
 *
 * Every call's tokens and seconds are recorded, so cost and latency are
 * measured in the same run. With the placeholder writer the numbers mean
 * nothing, and the caller says so.
 */

export interface VoiceScore {
  creator: string;
  caption: string;
  /** Rule checks that failed, in words. Empty is a pass. */
  ruleFailures: string[];
  /** The blind reader picked the right creator. */
  recognized: boolean;
}

export interface CallLog {
  kind: string;
  inputTokens: number;
  outputTokens: number;
  seconds: number;
}

/** Wraps a provider so every call's usage is written to `log`. */
export function measured(provider: AIProvider, log: CallLog[]): AIProvider {
  return {
    name: provider.name,
    complete(request) {
      const outer = request.onUsage;
      return provider.complete({
        ...request,
        onUsage: (usage: AIUsage) => {
          log.push({ kind: request.kind, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, seconds: usage.seconds });
          outer?.(usage);
        },
      });
    },
  };
}

const EMOJI = /\p{Extended_Pictographic}/gu;

/** What a program can check about a caption against the creator's rules. */
export function checkRules(text: string, rules: FictionalCreator["rules"]): string[] {
  const failures: string[] = [];
  const emojis = text.match(EMOJI)?.length ?? 0;
  if (rules.emojis === "never" && emojis > 0) failures.push(`${emojis} emoji where the creator never uses them`);
  if (rules.emojis === "some" && emojis === 0) failures.push("no emoji where the creator always uses a few");
  if (rules.lowercase) {
    const capitals = text.match(/(^|[.!?]\s+)[A-Z]/g)?.length ?? 0;
    if (capitals > 0) failures.push(`${capitals} capitalized sentence starts where the creator writes in lowercase`);
  }
  for (const word of rules.banned) {
    if (new RegExp(`\\b${word}\\b`, "i").test(text)) failures.push(`uses "${word}"`);
  }
  return failures;
}

const READER_SYSTEM = `You compare writing styles. You are shown writing samples from several writers, each under a letter, and one new caption. Decide which writer most likely wrote the new caption, from style alone. Reply with a single JSON object: {"writer":"A"}`;

/** Asks the model, blind, which creator wrote `caption`. Letters are shuffled each time. */
async function blindPick(caption: string, creators: FictionalCreator[], provider: AIProvider): Promise<string> {
  const order = [...creators];
  for (let i = order.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const letters = "ABCDEFG";
  const user = [
    ...order.map((c, i) => `WRITER ${letters[i]}\n${c.samples.map((s) => `"""\n${s.text}\n"""`).join("\n")}`),
    `NEW CAPTION\n"""\n${caption}\n"""`,
  ].join("\n\n");
  const raw = await provider.complete({ kind: "question", system: READER_SYSTEM, user, images: [] });
  const letter = /"writer"\s*:\s*"([A-G])"/.exec(raw)?.[1] ?? "";
  return order[letters.indexOf(letter)]?.id ?? "";
}

/**
 * Writes and scores each creator's last caption with the given provider. Run
 * after the journeys. With `examples`, the creator's samples are also there
 * as past work, so the request carries examples of their own writing
 * (lib/examples.ts); without, they are taken away, to compare the two.
 */
export async function measureVoices(runs: JourneyRun[], provider: AIProvider, { examples = false }: { examples?: boolean } = {}): Promise<VoiceScore[]> {
  const creators = runs.map((r) => r.fixture);
  const scores: VoiceScore[] = [];
  for (const run of runs) {
    await (examples ? samplesAsPastWork(run) : forgetSamples(run));
    await applyBrandVoicePatch({ samples: run.fixture.samples }, run.creatorId);
    await extractProfile({ provider, creatorId: run.creatorId, force: true });
    await applyBrandVoicePatch({ approved: true }, run.creatorId);
    const last = run.shootIds[run.shootIds.length - 1];
    await generateDraft(last, "narrative", { provider, force: true });
    await generateDraft(last, "carousel", { provider, force: true });
    const project = await getProject(last);
    const caption = project.carousel?.postCaption ?? carouselToText(project);
    scores.push({
      creator: run.fixture.name,
      caption,
      ruleFailures: checkRules(caption, run.fixture.rules),
      recognized: (await blindPick(caption, creators, provider)) === run.fixture.id,
    });
  }
  return scores;
}
