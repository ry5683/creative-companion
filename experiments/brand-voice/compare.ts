import { randomInt } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AIProvider } from "@/lib/ai/provider";
import { buildVoiceSection, findSampleLeaks, getBrandVoice } from "@/lib/brandVoice";
import { blogToMarkdown, carouselToText } from "@/lib/drafts";
import { parseBlog, parseCarousel, requestDraft } from "@/lib/service";
import { getProject } from "@/lib/store";
import type { Project, VoiceSample } from "@/lib/types";
import { knownText } from "@/lib/verify";

/**
 * Brand voice comparison. Separate from the application.
 *
 * Writes the blog post and the carousel for one project three ways, from
 * the same approved narrative and the same facts:
 *
 *   none     no style guidance (what the app does without a profile)
 *   profile  the approved voice profile (what the app does with one)
 *   samples  the full writing samples in the prompt (never done by the app;
 *            here only to see whether the profile loses anything)
 */

export const ARMS = ["none", "profile", "samples"] as const;
export type Arm = (typeof ARMS)[number];

export function buildSamplesSection(samples: VoiceSample[]): string {
  return `STUDIO WRITING SAMPLES (pieces this studio published earlier, about other weddings and topics)
${samples.map((sample, index) => `--- Sample ${index + 1} (${sample.kind}) ---\n${sample.text.trim()}`).join("\n\n")}

How to use STUDIO WRITING SAMPLES:
- They show how to write, not what happened. Nothing in them is a fact about this wedding. Never reuse a name, place, vendor, date or event from them.
- Where they differ from rule 4 on "I" or "we", emoji, or tone, follow the samples.
- They never override rules 1, 2, 3, 5 and 6. If matching the voice would mean inventing a fact, a feeling or a claim, leave that part out.`;
}

function shuffled<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

const REVIEW_SHEET = `# Review sheet

Read all three versions of each piece before opening key.json.

For each version (1, 2, 3) of the blog post, then of the carousel:

| Question | 1 | 2 | 3 |
| --- | --- | --- | --- |
| Does it sound like our studio? (1 = not at all, 5 = we could have written it) | | | |
| Does it state anything that did not happen at this wedding? (list it) | | | |
| Does it mention a name, place or vendor from a different wedding? (list it) | | | |
| Does it state a feeling nobody told it about? (list it) | | | |
| How much editing before posting? (none / light / heavy / start over) | | | |

Which version would you post? Why?

Then open key.json. It also lists any names from the samples that a program
found in each version. Compare that with what you caught by eye.
`;

export async function runComparison(options: { projectId: string; provider: AIProvider; outDir: string }): Promise<string> {
  const project: Project = await getProject(options.projectId);
  if (!project.narrative?.approved) throw new Error("Approve this project's narrative first; every version is written from it.");
  const voice = await getBrandVoice();
  if (!voice.approved || !voice.profile) throw new Error("Approve a brand voice profile first.");
  const samples = voice.samples.filter((sample) => sample.text.trim());

  const known = knownText(project).join("\n");
  const key: Record<string, unknown> = { project: project.name, provider: options.provider.name };
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const out = path.join(options.outDir, stamp);
  await mkdir(out, { recursive: true });

  for (const kind of ["blog", "carousel"] as const) {
    if (kind === "carousel" && project.photos.length === 0) continue;
    const styles: Record<Arm, string> = {
      none: "",
      profile: buildVoiceSection(voice.profile, kind),
      samples: buildSamplesSection(samples),
    };
    const order = shuffled(ARMS);
    for (const [index, arm] of order.entries()) {
      const raw = await requestDraft(project, kind, options.provider, styles[arm]);
      const draftText =
        kind === "blog"
          ? blogToMarkdown({ ...project, blog: { ...parseBlog(project, raw) } as Project["blog"] })
          : carouselToText({ ...project, carousel: { ...parseCarousel(project, raw) } as Project["carousel"] });
      const name = `${kind}-${index + 1}`;
      await writeFile(path.join(out, `${name}.md`), `${draftText.trim()}\n`);
      key[name] = {
        version: arm,
        // Names and years from the samples that are not facts of this wedding.
        sampleNamesFound: findSampleLeaks(samples, draftText).filter((term) => !known.toLowerCase().includes(term.toLowerCase())),
        bracketsLeft: /\[[^\]\n]{1,30}\]/.test(draftText.replace(/\[[^\]]*\]\([^)]*\)/g, "")),
      };
    }
  }

  await writeFile(path.join(out, "key.json"), `${JSON.stringify(key, null, 2)}\n`);
  await writeFile(path.join(out, "review.md"), REVIEW_SHEET);
  return out;
}
