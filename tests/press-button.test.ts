import { describe, expect, it } from "vitest";
import { pressButton } from "../src/lib/pressButton";

/** A stand-in page: buttons with a name, a click counter, and a size on screen. */
function page(labels: string[]) {
  const pressed: string[] = [];
  const els = labels.map((label) => ({
    innerText: label,
    disabled: false,
    closest: () => null,
    getAttribute: () => null,
    getClientRects: () => [1],
    click: () => pressed.push(label),
  }));
  return { root: { querySelectorAll: () => els } as unknown as ParentNode, pressed };
}

describe("pressing a button by its name", () => {
  it("matches whole words, not the start of a word", () => {
    const { root, pressed } = page(["App", "Approved"]);
    expect(pressButton("approve Jordan's posts", root, "whole").ok).toBe(false);
    expect(pressed).toEqual([]);
  });

  it("still presses a button named at the start of what was said", () => {
    const { root, pressed } = page(["Photos and notes · 12 photos", "Calendar"]);
    expect(pressButton("Photos and notes", root, "whole")).toEqual({ ok: true, label: "Photos and notes · 12 photos" });
    expect(pressed).toEqual(["Photos and notes · 12 photos"]);
  });

  it("never presses a button that deletes, publishes, sends or pays: he asks first instead", () => {
    for (const label of ["Post it", "Post now", "Try again now", "Publish", "Send", "Delete shoot", "Upgrade to Studio"]) {
      const { root, pressed } = page([label, "Calendar"]);
      for (const match of ["whole", "fuzzy"] as const) expect(pressButton(label, root, match), label).toEqual({ ok: false, reason: "danger" });
      expect(pressed).toEqual([]);
    }
  });
});
