import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MADE_BY, missingMigration } from "@/lib/dbErrors";

/** "Run this file" must name the file that makes what's missing, not the feature that tripped over it. */
describe("naming the database file to run", () => {
  it("knows which file really makes each table and function", () => {
    for (const [name, file] of Object.entries(MADE_BY)) {
      const sql = readFileSync(path.resolve(import.meta.dirname, "../supabase/migrations", file), "utf8");
      expect(new RegExp(`create (table (if not exists )?|or replace function )public\\.${name}\\b`).test(sql), `${name} in ${file}`).toBe(true);
    }
  });

  it("names the funnel when the admin board reads its missing table", () => {
    expect(missingMigration({ message: 'relation "public.app_events" does not exist' }, "20261215000000_admin_board.sql")).toBe("20261206120000_funnel.sql");
    expect(missingMigration({ message: "function public.plan_from(uuid) does not exist" }, "x.sql")).toBe("20261207000000_plans.sql");
  });

  it("keeps the feature's own file when its function is what's missing", () => {
    const error = { message: "Could not find the function public.admin_people(p_key) in the schema cache" };
    expect(missingMigration(error, "20261215000000_admin_board.sql")).toBe("20261215000000_admin_board.sql");
  });

  it("asks for the files in order when only a column is missing", () => {
    expect(missingMigration({ message: 'column s.granted_plan does not exist' }, "a.sql")).toBeNull();
  });
});
