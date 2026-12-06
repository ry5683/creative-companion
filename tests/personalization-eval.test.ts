import { describe, expect, it } from "vitest";
import { CREATORS } from "../experiments/personalization/creators";
import { measureJourneys, scorePairs, scoreScopes } from "../experiments/personalization/measure";
import { useTempDataDir } from "./helpers";

/**
 * The personalization study's mechanics, run with the placeholder writer
 * (see experiments/personalization). These checks hold today and must keep
 * holding; the baseline numbers themselves are recorded in
 * docs/plans/personalization.md and printed by `npm run eval:personalization`.
 */
describe("personalization study", () => {
  useTempDataDir();

  it("runs all three creators and keeps each one's learning to themselves", async () => {
    const { scores } = await measureJourneys(CREATORS);
    expect(scores).toHaveLength(3);
    for (const score of scores) {
      expect(score.leaksFromOthers).toEqual([]);
      expect(score.shootOnlyLeaks).toEqual([]);
      expect(score.lost).toEqual([]);
      expect(score.missingEverywhere).toEqual([]);
      expect(score.knownFactsVisible.hit).toBe(score.knownFactsVisible.of);
    }
  }, 60_000);

  it("scores matching and filing against the labeled examples", async () => {
    const pairs = await scorePairs();
    const scopes = await scoreScopes();
    expect(pairs.paraphrasesMerged.of).toBe(24);
    expect(scopes.of).toBe(40);
    // Filing is rules, not a model: hold it at 90% or better on both sets.
    expect(scopes.right / scopes.of).toBeGreaterThanOrEqual(0.9);
    const heldOut = await scoreScopes(undefined, "held-out");
    expect(heldOut.right / heldOut.of).toBeGreaterThanOrEqual(0.9);
  });
});
