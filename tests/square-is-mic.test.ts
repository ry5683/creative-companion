import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { wavesGlyph } from "../src/lib/mark";

const src = (f: string) => readFileSync(join(__dirname, "../src", f), "utf8");
const css = src("app/globals.css");

describe("your square is the mic", () => {
  it("draws no mic on your square anywhere", () => {
    for (const f of ["components/companion/BarCompanion.tsx", "lib/companion/lively.ts", "lib/companion/visit.ts", "lib/mark.ts"]) {
      expect(src(f)).not.toMatch(/micGlyph/);
    }
    // The Say it pad shows waves, not a mic icon.
    expect(src("components/VoiceNote.tsx")).not.toMatch(/cc-say-pad-mic|cc-rec-dot/);
  });

  it("listening changes only your square: no rings, no lines around the bar, no breathing mark", () => {
    expect(src("components/VoiceBar.tsx")).not.toMatch(/cc-listen-edge|cc-voice-ring/);
    expect(css).not.toMatch(/cc-listen-lap|cc-mark-breathe|cc-mark-speak|cc-you-glow/);
    expect(css).toMatch(/\.cc-you-waves \{/);
  });

  it("the waves keep playing with Less motion and with the device's reduced motion", () => {
    expect(css).toMatch(/html\[data-motion="less"\] :is\(\.cc-you-waves, \.cc-say-pad-waves\) i \{\s*animation-duration: 900ms !important;\s*animation-iteration-count: infinite !important;/);
    const reduced = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce) {\nhtml :is("));
    expect(reduced).toMatch(/html :is\(\.cc-you-waves, \.cc-say-pad-waves\) i \{\s*animation-duration: 900ms !important;/);
  });

  it("Less motion fades what comes and goes instead of changing it in a blink", () => {
    expect(css).toMatch(/--less-fade: 150ms/);
    expect(css).toMatch(/html\[data-motion="less"\] :is\([^)]*\.cc-rise[^)]*\) \{\s*animation: cc-less-in var\(--less-fade\)/);
    expect(css).toMatch(/html\[data-motion="less"\] :is\([^)]*\.cc-sink[^)]*\) \{\s*animation: cc-less-out var\(--less-fade\)/);
    expect(src("lib/access.ts")).toMatch(/export const LESS_FADE_MS = 150;/);
  });

  it("the waves are four bars that settle flat", () => {
    const live = wavesGlyph(50, 50, 40, 1.3);
    expect(live.match(/<rect /g)).toHaveLength(4);
    const flat = wavesGlyph(50, 50, 40, 1.3, 0, 1);
    for (const h of flat.matchAll(/height="([\d.]+)"/g)) expect(Number(h[1])).toBeCloseTo(10, 0);
  });
});
