import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { resetSquare, squareAdded, squareAdding, squareSaved, squareSnapshot } from "../src/lib/yourSquare";

/*
 * Dec 9, Ryan: your square is a quiet status light, not a second character.
 * It never travels and never makes you wait: a box you type in takes on a
 * ring in your color while your square stays in the bar, and the square
 * itself shows what's yours (something new waiting, photos going in, saved,
 * offline).
 */
const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

describe("your square as a status light", () => {
  beforeEach(() => resetSquare());

  it("the text box never brings your square over: nothing flies to it", () => {
    const mic = read("src/components/FieldMic.tsx");
    expect(mic).not.toMatch(/visitSpot\(/);
    expect(mic).not.toMatch(/youAway\(/);
    // The ring is in your square's color, whatever color that is.
    const css = read("src/app/globals.css");
    const ring = css.slice(css.indexOf("\n[data-cc-box] {"), css.indexOf("}", css.indexOf("\n[data-cc-box] {")));
    expect(ring).toContain("var(--you)");
  });

  it("keeps the mic inside the box, placed with the page so the keyboard can't strand it", () => {
    const css = read("src/app/globals.css");
    const block = (name: string) => css.slice(css.indexOf(`\n${name} {`), css.indexOf("}", css.indexOf(`\n${name} {`)));
    // Fixed things stay put when iOS scrolls the home-screen app for the keyboard; the ring and mic must not.
    expect(block(".cc-field-ring")).toContain("position: absolute");
    expect(block(".cc-field-mic")).toContain("position: absolute");
    expect(block(".cc-field-ring")).toContain("pointer-events: none");
    // The ring is its own layer: an !important ring would block its own keyframes.
    expect(block(".cc-field-ring-edge")).not.toContain("!important");
    expect(block(".cc-field-ring-edge")).toContain("animation:");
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
    const block = css.slice(css.indexOf(".cc-you-status {"), css.indexOf("/* Open, the field starts a little way off"));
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
