import { describe, expect, it } from "vitest";
import { materialSummary } from "@/components/ShootMaterial";
import type { Project } from "@/lib/types";

const shoot = (over: Partial<Project>) => ({ photos: [], notes: [], details: [], ...over }) as unknown as Project;

describe("Photos and notes, folded", () => {
  it("says what's in it in one line", () => {
    expect(materialSummary(shoot({}))).toBe("0 photos · no notes yet");
    expect(
      materialSummary(
        shoot({
          photos: [{ id: "a" }] as Project["photos"],
          notes: [{ id: "n", text: "Rain stopped" }, { id: "m", text: "  " }] as Project["notes"],
          details: [{ id: "d", label: "Venue", value: "Sonoma" }] as Project["details"],
        }),
      ),
    ).toBe("1 photo · 1 note · 1 detail");
  });
});
