import { describe, expect, it } from "vitest";
import { isMissingFromDatabase } from "@/lib/dbErrors";

describe("missing database parts", () => {
  it("are recognized when a migration hasn't been run", () => {
    expect(isMissingFromDatabase({ code: "PGRST205", message: "Could not find the table 'public.review_links' in the schema cache" })).toBe(true);
    expect(isMissingFromDatabase({ code: "42P01", message: 'relation "public.review_links" does not exist' })).toBe(true);
    expect(isMissingFromDatabase({ code: "PGRST202", message: "Could not find the function public.my_plan without parameters in the schema cache" })).toBe(true);
    expect(isMissingFromDatabase({ message: "function public.start_shoot() does not exist" })).toBe(true);
  });

  it("are not confused with other errors", () => {
    expect(isMissingFromDatabase(null)).toBe(false);
    expect(isMissingFromDatabase({ code: "P0001", message: "cc_shoot_limit" })).toBe(false);
    expect(isMissingFromDatabase({ code: "42501", message: "permission denied for table review_links" })).toBe(false);
  });
});
