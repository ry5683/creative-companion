/**
 * Telling "this part of the database isn't set up yet" apart from other
 * database errors.
 *
 * Each feature brings its own file in supabase/migrations/. Until that
 * file has been run on the hosted database, its tables and functions are
 * missing, and Supabase answers with one of these:
 * - PGRST205 / 42P01: the table doesn't exist ("Could not find the table … in the schema cache")
 * - PGRST202 / 42883: the function doesn't exist ("Could not find the function … in the schema cache")
 */
const MISSING_CODES = new Set(["PGRST205", "42P01", "PGRST202", "42883"]);

export function isMissingFromDatabase(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  if (error.code && MISSING_CODES.has(error.code)) return true;
  return /schema cache|does not exist/i.test(error.message ?? "");
}

/** One server log line that names the migration still to run, so the fix is obvious from the log. */
export function logMissingMigration(what: string, migration: string): void {
  console.error(`[setup] ${what} is missing from the database. Run supabase/migrations/${migration} in the Supabase SQL editor.`);
}
