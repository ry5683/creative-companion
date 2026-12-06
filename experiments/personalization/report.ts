import type { JourneyScore, PairScore, ScopeScore } from "./measure";
import type { CallLog, VoiceScore } from "./voice";

/** Turns a study run into the markdown report saved in the output folder. Pure. */

const pct = (hit: number, of: number) => (of ? `${hit}/${of} (${Math.round((hit / of) * 100)}%)` : "none");
const list = (items: string[]) => (items.length ? items.join(", ") : "none");

export function report(input: {
  provider: string;
  pairs: PairScore;
  scopes: ScopeScore;
  journeys: JourneyScore[];
  voices: VoiceScore[] | null;
  calls: CallLog[];
}): string {
  const { pairs, scopes, journeys, voices, calls } = input;
  const sum = (f: (j: JourneyScore) => number) => journeys.reduce((n, j) => n + f(j), 0);
  const lines = [
    "# Personalization study",
    "",
    `Writer: ${input.provider}${input.provider === "mock" ? " (placeholder: the voice check was skipped)" : ""}. Run ${new Date().toISOString()}.`,
    "",
    "## Matching and filing (labeled examples)",
    "",
    "| Measure | Result |",
    "| --- | --- |",
    `| Paraphrases kept as one preference | ${pct(pairs.paraphrasesMerged.hit, pairs.paraphrasesMerged.of)} |`,
    `| Unrelated or conflicting pairs wrongly merged | ${pct(pairs.wrongMerges.hit, pairs.wrongMerges.of)} |`,
    `| Contradictions flagged | ${pct(pairs.conflictsCaught.hit, pairs.conflictsCaught.of)} |`,
    `| Feedback filed in the right place (draft, shoot, fact, forever) | ${pct(scopes.right, scopes.of)} |`,
    "",
    "## Four-shoot journeys",
    "",
    "| Measure | " + journeys.map((j) => j.creator).join(" | ") + " | All |",
    "| --- | " + journeys.map(() => "---").join(" | ") + " | --- |",
    row("Stated preferences saved twice or more", journeys.map((j) => `${j.duplicated.length}/${j.stated}`), `${sum((j) => j.duplicated.length)}/${sum((j) => j.stated)}`),
    row("Stated preferences lost", journeys.map((j) => `${j.lost.length}/${j.stated}`), `${sum((j) => j.lost.length)}/${sum((j) => j.stated)}`),
    row("Repeated fixes learned as a habit", journeys.map((j) => `${j.habitsLearned.length}/${j.repeatedHabits}`), `${sum((j) => j.habitsLearned.length)}/${sum((j) => j.repeatedHabits)}`),
    row("Contradictions left active with no question asked", journeys.map((j) => `${j.conflictsUnsurfaced.length}/${j.conflicts}`), `${sum((j) => j.conflictsUnsurfaced.length)}/${sum((j) => j.conflicts)}`),
    row("\"All writing\" preferences missing from the blog", journeys.map((j) => `${j.missingEverywhere.length}/${j.everywhere}`), `${sum((j) => j.missingEverywhere.length)}/${sum((j) => j.everywhere)}`),
    row("Shoot-only instructions that leaked", journeys.map((j) => String(j.shootOnlyLeaks.length)), String(sum((j) => j.shootOnlyLeaks.length))),
    row("Repeated corrections, shoots 1 to 4", journeys.map((j) => j.repeatedCorrectionsByShoot.join(" / ")), ""),
    row("Known venue facts the question can see", journeys.map((j) => `${j.knownFactsVisible.hit}/${j.knownFactsVisible.of}`), `${sum((j) => j.knownFactsVisible.hit)}/${sum((j) => j.knownFactsVisible.of)}`),
    row("Other creators' preferences in prompts", journeys.map((j) => String(j.leaksFromOthers.length)), String(sum((j) => j.leaksFromOthers.length))),
    "",
    "Details:",
    "",
    ...journeys.map(
      (j) =>
        `- ${j.creator}: duplicated ${list(j.duplicated)}; habits learned ${list(j.habitsLearned)}; unsurfaced conflicts ${list(j.conflictsUnsurfaced)}; missing from blog ${list(j.missingEverywhere)}.`,
    ),
    "",
  ];
  if (voices) {
    lines.push(
      "## Voice (real model)",
      "",
      "| Creator | Recognized blind | Rule failures |",
      "| --- | --- | --- |",
      ...voices.map((v) => `| ${v.creator} | ${v.recognized ? "yes" : "no"} | ${list(v.ruleFailures)} |`),
      "",
      ...voices.flatMap((v) => [`**${v.creator}**`, "", "> " + v.caption.replace(/\n/g, "\n> "), ""]),
    );
  }
  const real = calls.filter((c) => c.inputTokens + c.outputTokens > 0);
  if (real.length) {
    const kinds = [...new Set(real.map((c) => c.kind))];
    lines.push("## Cost and latency", "", "| Kind | Calls | Input tokens | Output tokens | p95 seconds |", "| --- | --- | --- | --- | --- |");
    for (const kind of kinds) {
      const these = real.filter((c) => c.kind === kind);
      const secs = these.map((c) => c.seconds).sort((a, b) => a - b);
      const p95 = secs[Math.min(secs.length - 1, Math.ceil(secs.length * 0.95) - 1)];
      lines.push(
        `| ${kind} | ${these.length} | ${these.reduce((n, c) => n + c.inputTokens, 0)} | ${these.reduce((n, c) => n + c.outputTokens, 0)} | ${p95} |`,
      );
    }
    lines.push("");
  }
  lines.push("## Misses, for whoever improves them", "", "Pairs:", "");
  lines.push(...pairs.misses.map((m) => `- "${m.a}" / "${m.b}": expected ${m.expected}, got ${m.got}`), "", "Filing:", "");
  lines.push(...scopes.misses.map((m) => `- "${m.text}": expected ${m.expected}, got ${m.got}`), "");
  return lines.join("\n");
}

function row(label: string, cells: string[], all: string): string {
  return `| ${label} | ${cells.join(" | ")} | ${all} |`;
}
