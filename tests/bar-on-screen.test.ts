import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hiddenBelow, keyboardLift } from "@/lib/screenBottom";

/*
 * Ryan (Dec 8): in the installed iPhone app the bottom bar sat below the
 * screen, where it couldn't be tapped. iOS 26/27 can make the layout taller
 * than what's on the glass, so bottom: 0 isn't the bottom of the screen.
 * Everything pinned to the bottom goes through --cc-below-screen instead
 * (globals.css, lib/screenBottom.ts).
 */
const root = join(__dirname, "..");
const css = readFileSync(join(root, "src/app/globals.css"), "utf8");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx$/.test(name) ? [path] : [];
  });
}

describe("the bottom bar stays on the screen", () => {
  it("lifts the bar by however much of the layout is below the screen", () => {
    expect(css).toMatch(/--cc-below-screen: max\(var\(--cc-view-gap\), calc\(100% - var\(--cc-seen-h\)\)\);/);
    // In the installed app, the screen's height comes from svh/dvh, never vh (which counts the status bar there).
    expect(css).toMatch(/@media \(display-mode: standalone\) \{\s*:root \{\s*--cc-seen-h: min\(100svh, 100dvh\);/);
    expect(css).toMatch(/\.cc-voice-dock \{\s*bottom: calc\(var\(--cc-below-screen\) \+ var\(--cc-kb-lift\)\);/);
    // The page itself ends where the screen does, so its last lines aren't hidden under the bar.
    expect(css).toMatch(/html \{\s*height: min\(100%, var\(--cc-seen-h\)\);/);
  });

  it("never pins the bar with bottom-0", () => {
    const voice = readFileSync(join(root, "src/components/VoiceContext.tsx"), "utf8");
    const dock = /className="(cc-voice-dock[^"]*)"/.exec(voice)![1];
    expect(dock).toContain("fixed");
    expect(dock).not.toMatch(/\bbottom-0\b/);
    expect(voice).toMatch(/watchScreenBottom\(\)/);
  });

  it("has nothing else pinned to the bottom with a plain bottom: 0", () => {
    for (const block of css.split("}")) {
      if (/position: fixed/.test(block)) expect(block, block).not.toMatch(/\bbottom: 0;/);
    }
    for (const file of files(join(root, "src"))) {
      const text = readFileSync(file, "utf8");
      for (const [cls] of text.matchAll(/"[^"\n]*\bfixed\b[^"\n]*"|`[^`\n]*\bfixed\b[^`\n]*`/g)) {
        const pinnedLow = /\bbottom-0\b/.test(cls) || (/\binset-0\b/.test(cls) && /(^|\s)items-end\b/.test(cls));
        if (pinnedLow) expect(cls, `${file}: use bottom-[var(--cc-below-screen)]`).toContain("bottom-[var(--cc-below-screen)]");
      }
    }
  });

  it("measures a view left panned after the keyboard closes", () => {
    const at = { layoutHeight: 812, viewTop: 0, viewHeight: 812, scale: 1, typing: false };
    expect(hiddenBelow(at)).toBe(0);
    expect(hiddenBelow({ ...at, viewHeight: 750 })).toBe(62);
    expect(hiddenBelow({ ...at, viewTop: 10, viewHeight: 740 })).toBe(62);
    // Typing: the keyboard covers the bottom on purpose.
    expect(hiddenBelow({ ...at, viewHeight: 450, typing: true })).toBe(0);
    // Zoomed in by the person: leave it.
    expect(hiddenBelow({ ...at, viewHeight: 400, scale: 2 })).toBe(0);
    // Tiny rounding gaps and half-screen readings mid-change are ignored.
    expect(hiddenBelow({ ...at, viewHeight: 811.6 })).toBe(0);
    expect(hiddenBelow({ ...at, viewHeight: 300 })).toBe(0);
  });
});

describe("typing into the voice bar on a phone", () => {
  const up = { layoutHeight: 844, viewTop: 0, viewHeight: 508, scale: 1, typing: true, inBar: true };
  it("lifts the bar by the keyboard's height so its text box shows above the keys", () => {
    expect(keyboardLift(up)).toBe(336);
    // iOS may pan the view to the box; the lift is then only what's still covered.
    expect(keyboardLift({ ...up, viewTop: 120 })).toBe(216);
  });
  it("leaves the bar alone otherwise", () => {
    expect(keyboardLift({ ...up, inBar: false })).toBe(0);
    expect(keyboardLift({ ...up, typing: false })).toBe(0);
    expect(keyboardLift({ ...up, scale: 2 })).toBe(0);
    expect(keyboardLift({ ...up, viewHeight: 844 })).toBe(0);
  });
});
