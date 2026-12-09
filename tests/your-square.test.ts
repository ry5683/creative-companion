import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { resetSquare, squareAdded, squareAdding, squareSaved, squareSnapshot } from "../src/lib/yourSquare";

/*
 * Dec 9, Ryan approved "Your square, redone": your square pops (never flies)
 * into the box you tap, its color washes from your fingertip into the box's
 * own border, and a mic sits inside the box. On his iPhone the first try drew
 * a second ring off the box and a mic floating over the tabs above it, so
 * these guard against both. In the bar it's a quiet status light (something
 * new waiting, photos going in, saved, offline).
 */
const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

describe("your square as a status light", () => {
  beforeEach(() => resetSquare());

  it("pops into the box instead of flying, and the mic stays inside the box", () => {
    const mic = read("src/components/FieldMic.tsx");
    expect(mic).not.toMatch(/visitSpot\(/);
    expect(mic).toMatch(/splash\(field,/);
    // Placed from the box's own edges (never above its top), and hidden when something covers it.
    const spot = mic.slice(mic.indexOf("function micSpot("), mic.indexOf("function uncovered("));
    expect(spot).toMatch(/r\.right - size - INSET/);
    expect(spot).not.toMatch(/r\.top - /);
    expect(mic).toMatch(/uncovered\(box, el, cx, cy\)/);
    // Dec 9 on his iPhone it still floated over the tabs: screen-fixed spots shift while the
    // keyboard pans the page. The mic and the splash layers live in the page instead.
    expect(mic).toMatch(/inside\(pageLayer\(\), spot\)/);
    // Dec 9 again: it arrived late and slid into place while the page panned. The box paints
    // the mic itself now (a background picture), so it shows on the tap and can't drift.
    expect(mic).toMatch(/field\.style\.setProperty\("--cc-mic", micArt\(listening\)\)/);
    expect(mic).not.toMatch(/delay: 380/);
    // ...but it arrives last, as the wash from your fingertip reaches the box's end (Ryan, Dec 9).
    expect(mic).toMatch(/setProperty\("--cc-mic-delay"/);
    const css = read("src/app/globals.css");
    for (const name of [".cc-field-mic {", ".cc-box-mic-ghost {"]) {
      const start = css.indexOf(name);
      expect(css.slice(start, css.indexOf("}", start))).toContain("position: absolute");
    }
  });

  it("one edge only: the box's own border takes your color, no outline around it", () => {
    const css = read("src/app/globals.css");
    const start = css.indexOf('\n[data-cc-box]:not([data-cc-box="leaving"]) {');
    const ring = css.slice(start, css.indexOf("}", start));
    expect(ring).toContain("outline: none !important");
    expect(ring).toContain("border-color: var(--you) !important");
    expect(css).not.toMatch(/\[data-cc-box[^\]]*\][^{]*\{[^}]*outline-offset/);
  });

  it("the Settings save bar steps aside while you type on a phone", () => {
    expect(read("src/components/SettingsView.tsx")).toMatch(/className=\{`cc-float-save /);
    expect(read("src/components/VoiceContext.tsx")).toMatch(/toggleAttribute\("data-page-typing", typingOnPage\)/);
    expect(read("src/app/globals.css")).toMatch(/html\[data-page-typing\] \.cc-float-save \{[^}]*visibility: hidden/);
  });

  it("is drawn inside the bar's mark, and its words sit outside the button", () => {
    const bar = read("src/components/VoiceBar.tsx");
    const button = bar.slice(bar.indexOf('className="cc-voice-mark"'), bar.indexOf("</button>", bar.indexOf('className="cc-voice-mark"')));
    expect(button).toContain("<YourSquareLight />");
    expect(button).not.toContain("<YourSquareWords />");
    expect(bar).toContain("<YourSquareWords />");
  });

  it("only uses your square's color, never a fixed orange", () => {
    const css = read("src/app/globals.css");
    const block = css.slice(css.indexOf(".cc-you-status {"), css.indexOf(".cc-you-count {"));
    expect(block).toContain("var(--you)");
    expect(block).not.toMatch(/#f28c38/i);
  });

  it("reports photos going in, and the check only when at least one went in", () => {
    squareAdding(0, 3);
    squareAdding(2, 3);
    squareAdding(9, 3); // never past the total
    expect(squareSnapshot().adding).toEqual({ done: 3, total: 3 });
    squareAdded();
    expect(squareSnapshot().adding).toBeNull();
    expect(squareSnapshot().addedAt).toBeGreaterThan(0);

    resetSquare();
    squareAdding(0, 2);
    squareAdded(); // stopped before any went in: no check
    expect(squareSnapshot().addedAt).toBe(0);

    squareSaved();
    expect(squareSnapshot().savedAt).toBeGreaterThan(0);
  });

  it("photos added from a shoot fill your square, and it always lets go", () => {
    const sections = read("src/components/sections.tsx");
    const upload = sections.slice(sections.indexOf("export async function uploadPhotos("));
    expect(upload).toMatch(/squareAdding\(0, batch\.length\)/);
    expect(upload).toMatch(/finally \{\s*squareAdded\(\);/);
  });
});
