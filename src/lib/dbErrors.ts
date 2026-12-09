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

/**
 * Which migration makes each table or function that other features lean on.
 * A feature's own function can be there while one it reads is not (the admin
 * board reads the funnel's and the plans' tables), and then the database
 * names the missing piece, not the feature: this turns that name back into
 * the file to run. tests/db-errors.test.ts checks each file really makes it.
 */
export const MADE_BY: Record<string, string> = {
  ai_calls: "20261124120000_ai_usage.sql",
  ai_limits: "20261124120000_ai_usage.sql",
  public_limits: "20261206000000_public_site.sql",
  waitlist: "20261206000000_public_site.sql",
  app_events: "20261206120000_funnel.sql",
  site_daily: "20261206120000_funnel.sql",
  site_visits: "20261206120000_funnel.sql",
  subscriptions: "20261207000000_plans.sql",
  shoot_starts: "20261207000000_plans.sql",
  plan_limits: "20261207000000_plans.sql",
  plan_from: "20261207000000_plans.sql",
  review_links: "20261208000000_review_links.sql",
  make_tester: "20261209000000_testers.sql",
  scheduled_posts: "20261210000000_publishing.sql",
  social_accounts: "20261210000000_publishing.sql",
  push_subscriptions: "20261213000000_approve_to_post.sql",
  connect_codes: "20261214000000_connect_codes.sql",
  admins: "20261215000000_admin_board.sql",
  feedback: "20261215000000_admin_board.sql",
  require_admin: "20261215000000_admin_board.sql",
  access_requests: "20261216000000_invites.sql",
  invite_codes: "20261216000000_invites.sql",
  audit_log: "20261217000000_audit.sql",
  audit_settings: "20261217000000_audit.sql",
};

/**
 * The migration to run for a "missing" error: the one that makes the table
 * or function the database named, else `fallback` (the feature's own file).
 * `null` for a missing column: some newer file changed a table that's there,
 * so the fix is running the files in order.
 */
export function missingMigration(error: { message?: string | null } | null | undefined, fallback: string): string | null {
  const message = error?.message ?? "";
  if (/column .* does not exist/i.test(message)) return null;
  const named =
    /relation "(?:public\.)?([a-z_]+)" does not exist/i.exec(message)?.[1] ??
    /function (?:public\.)?([a-z_]+)\(/i.exec(message)?.[1] ??
    /the table 'public\.([a-z_]+)'/i.exec(message)?.[1];
  return (named && MADE_BY[named.toLowerCase()]) || fallback;
}
