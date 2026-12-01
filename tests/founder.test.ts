import { describe, expect, it } from "vitest";
import { isFounderEmail } from "@/lib/founder";

describe("isFounderEmail", () => {
  it("matches the founder's email, ignoring case and spaces", () => {
    expect(isFounderEmail("Founder@Example.com", " founder@example.com ")).toBe(true);
  });

  it("refuses anyone else", () => {
    expect(isFounderEmail("tester@example.com", "founder@example.com")).toBe(false);
  });

  it("refuses everyone when the founder's email isn't set", () => {
    expect(isFounderEmail("founder@example.com", undefined)).toBe(false);
    expect(isFounderEmail("", "")).toBe(false);
    expect(isFounderEmail(null, "founder@example.com")).toBe(false);
  });
});
