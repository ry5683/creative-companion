import { describe, expect, it } from "vitest";
import { perPersonLimit } from "@/lib/limits";

describe("per-person limits", () => {
  it("allows up to the limit, then refuses with 429", () => {
    const check = perPersonLimit(2, 60_000, "Slow down.");
    check();
    check();
    try {
      check();
      throw new Error("should have refused");
    } catch (error) {
      expect((error as { status?: number }).status).toBe(429);
      expect((error as Error).message).toBe("Slow down.");
    }
  });
});
