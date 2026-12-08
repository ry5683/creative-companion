import { describe, expect, it } from "vitest";
import { BRAND_PATHS, BRAND_RULES, brandMarkFits, type Brand } from "@/components/platformIcons";

// Platform logos must follow each platform's brand rules (see BRAND_RULES).
describe("platform marks", () => {
  const brands = Object.keys(BRAND_PATHS) as Brand[];

  it("has a rule for every mark", () => {
    for (const b of brands) expect(BRAND_RULES[b], b).toBeDefined();
  });

  it("never shows a mark below the platform's smallest size", () => {
    expect(brandMarkFits("instagram", 28)).toBe(false);
    expect(brandMarkFits("instagram", 29)).toBe(true);
    expect(brandMarkFits("linkedin", 20)).toBe(false);
    expect(brandMarkFits("facebook", 16)).toBe(true);
    for (const b of brands) expect(BRAND_RULES[b].minPx, b).toBeGreaterThanOrEqual(16);
  });

  it("shows each mark only in a color its platform allows", () => {
    const allowed: Record<Brand, string[]> = {
      instagram: ["currentColor"],
      facebook: ["#0866FF"],
      x: ["currentColor"],
      threads: ["currentColor"],
      linkedin: ["#0A66C2", "currentColor"],
      tiktok: ["currentColor"],
      bluesky: ["#1185FE"],
      pinterest: ["#E60023", "currentColor"],
      // Our own shopfront drawing, not Google's mark.
      google: ["currentColor"],
    };
    for (const b of brands) expect(allowed[b], b).toContain(BRAND_RULES[b].color);
  });
});
