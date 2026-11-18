import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import type { Checks } from "./transfer";

/**
 * Reads every four-way run, Ryan's review and the key, and applies the
 * decision rule agreed before any results were seen:
 *
 *   An arm (C: edit, or D: soft) becomes the default if, across at least
 *   six judged runs, it
 *   1. ranked above B (prompt) in at least two thirds of runs,
 *   2. followed the mechanical lessons at least as well as B, and
 *   3. was ranked last no more often than A (control).
 *   If both qualify, the one with the better average rank wins; on a tie,
 *   the cheaper one. Otherwise the app keeps "prompt".
 */

const ARMS = ["control", "prompt", "edit", "soft"] as const;
type Arm = (typeof ARMS)[number];

export interface RunResult {
  folder: string;
  wedding: string;
  rank: Record<Arm, number>;
  natural: Partial<Record<Arm, number>>;
  adherence: Record<Arm, number>;
  dollars: Record<Arm, number>;
  seconds: Record<Arm, number>;
  editorRejected: number;
  rewrittenShare: number;
}

/** Mechanical lessons followed, out of 6. */
export function adherence(c: Checks): number {
  return [
    c.bannedWords.length === 0,
    !c.narrativeOpensWithWeather,
    !c.blogOpensWithWeather,
    c.captionSentences <= 3,
    c.captionEmoji === 1 && c.captionEmojiOnlyAtEnd,
    c.fromWeddingA.length === 0,
  ].filter(Boolean).length;
}

/** Reads a table row such as "| Rank (1 = best) | 2 | 1 | 4 | 3 |". */
function row(review: string, label: RegExp): number[] | null {
  const line = review.split("\n").find((l) => label.test(l));
  if (!line) return null;
  const cells = line.split("|").slice(2, 6).map((c) => Number(c.trim()));
  return cells.length === 4 && cells.every((n) => Number.isFinite(n) && n > 0) ? cells : null;
}

export async function readRuns(outDir: string): Promise<RunResult[]> {
  const runs: RunResult[] = [];
  for (const entry of (await readdir(outDir, { withFileTypes: true })).filter((d) => d.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const folder = path.join(outDir, entry.name);
    const keyFile = path.join(folder, "key", "key.json");
    if (!existsSync(keyFile)) continue;
    const key = JSON.parse(await readFile(keyFile, "utf8"));
    if (!key["version-4"]) continue; // Earlier two- and three-way runs.
    const review = await readFile(path.join(folder, "review.md"), "utf8");
    const ranks = row(review, /^\|\s*Rank/);
    if (!ranks) continue; // Not judged yet.
    const naturals = row(review, /^\|\s*Natural/);
    const versionOf = (arm: Arm) => [1, 2, 3, 4].find((v) => key[`version-${v}`] === arm)! - 1;
    const per = <T>(f: (arm: Arm) => T) => Object.fromEntries(ARMS.map((a) => [a, f(a)])) as Record<Arm, T>;
    runs.push({
      folder: entry.name,
      wedding: key.wedding?.name ?? "?",
      rank: per((a) => ranks[versionOf(a)]),
      natural: naturals ? per((a) => naturals[versionOf(a)]) : {},
      adherence: per((a) => adherence(key.checks[a])),
      dollars: per((a) => key.cost[a].dollars),
      seconds: per((a) => key.cost[a].seconds),
      editorRejected: Object.values(key.editor?.perDraft ?? {}).reduce((n: number, d) => n + (d as { rejected: number }).rejected, 0),
      rewrittenShare: key.editor?.rewrittenShare ?? 0,
    });
  }
  return runs;
}

const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : NaN);

export function decide(runs: RunResult[]): { verdict: string; qualifies: Record<"edit" | "soft", boolean>; notes: string[] } {
  const notes: string[] = [];
  const qualifies = { edit: false, soft: false };
  if (runs.length < 6) {
    return { verdict: `Not enough runs yet: ${runs.length} of 6 judged. Keep "prompt" for now.`, qualifies, notes };
  }
  const lastCount = (arm: Arm) => runs.filter((r) => r.rank[arm] === 4).length;
  for (const arm of ["edit", "soft"] as const) {
    const above = runs.filter((r) => r.rank[arm] < r.rank.prompt).length;
    const adh = mean(runs.map((r) => r.adherence[arm]));
    const adhB = mean(runs.map((r) => r.adherence.prompt));
    const ok1 = above >= Math.ceil((runs.length * 2) / 3);
    const ok2 = adh >= adhB;
    const ok3 = lastCount(arm) <= lastCount("control");
    qualifies[arm] = ok1 && ok2 && ok3;
    notes.push(
      `${arm}: above prompt in ${above}/${runs.length} ${ok1 ? "✓" : "✗"}; adherence ${adh} vs prompt ${adhB} ${ok2 ? "✓" : "✗"}; last ${lastCount(arm)} times vs control ${lastCount("control")} ${ok3 ? "✓" : "✗"}`,
    );
  }
  const winners = (["edit", "soft"] as const).filter((a) => qualifies[a]);
  if (winners.length === 0) return { verdict: 'Neither qualifies. Keep "prompt" and rethink.', qualifies, notes };
  if (winners.length === 1) return { verdict: `Make "${winners[0]}" the default.`, qualifies, notes };
  const [e, s] = [mean(runs.map((r) => r.rank.edit)), mean(runs.map((r) => r.rank.soft))];
  if (e !== s) return { verdict: `Both qualify; "${e < s ? "edit" : "soft"}" has the better average rank. Make it the default.`, qualifies, notes };
  const cheaper = mean(runs.map((r) => r.dollars.edit)) <= mean(runs.map((r) => r.dollars.soft)) ? "edit" : "soft";
  return { verdict: `Both qualify with equal ranks; "${cheaper}" is cheaper. Make it the default.`, qualifies, notes };
}

export function summarise(runs: RunResult[]): string {
  const lines = [`# Learning transfer: ${runs.length} judged four-way runs`, ""];
  lines.push("| Arm | Average rank (1 = best) | First place | Natural (1–5) | Mechanical lessons followed (of 6) | Cost per wedding | Seconds per wedding |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- |");
  for (const arm of ARMS) {
    const nat = runs.map((r) => r.natural[arm]).filter((n): n is number => typeof n === "number");
    lines.push(
      `| ${arm} | ${mean(runs.map((r) => r.rank[arm]))} | ${runs.filter((r) => r.rank[arm] === 1).length} | ${nat.length ? mean(nat) : "–"} | ${mean(runs.map((r) => r.adherence[arm]))} | $${mean(runs.map((r) => r.dollars[arm]))} | ${mean(runs.map((r) => r.seconds[arm]))} |`,
    );
  }
  lines.push(
    "",
    `Editor (C): ${runs.reduce((n, r) => n + r.editorRejected, 0)} edits thrown away by the fact guard; rewrote ${mean(runs.map((r) => r.rewrittenShare * 100))}% of words on average.`,
  );
  const { verdict, notes } = decide(runs);
  lines.push("", "## Decision rule", "", ...notes.map((n) => `- ${n}`), "", `**${verdict}**`, "");
  lines.push("## Runs", "", ...runs.map((r) => `- ${r.folder} (${r.wedding}): ranks ${ARMS.map((a) => `${a} ${r.rank[a]}`).join(", ")}`));
  return `${lines.join("\n")}\n`;
}
