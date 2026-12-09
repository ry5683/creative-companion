/**
 * The admin board's server side. Server only.
 *
 * Two locks, both needed:
 * 1. The app's own check (isFounder: the account whose email is
 *    CC_FOUNDER_EMAIL). Anyone else gets "this page is for the founder".
 * 2. The database's check: each admin_* function needs the server's key
 *    (CC_DEMO_KEY) and runs as the signed-in person, who must be listed in
 *    public.admins (supabase/migrations/*_admin_board.sql).
 *
 * On a computer with no accounts (local runs) the board shows a made-up
 * sample (./sample), and says so.
 */

import { AppError } from "../errors";
import { isFounder } from "../founder";
import { funnelReport, summarize } from "../analytics";
import { isMissingFromDatabase, logMissingMigration, missingMigration } from "../dbErrors";
import { publicKey } from "../publicLimits";
import { getStorage, isHosted } from "../storage";
import { SupabaseStorage } from "../supabaseStorage";
import { buildBoard, type Board } from "./board";
import { sampleFeedback, samplePeople, sampleUsage, withSampleTesters } from "./sample";
import type { FeedbackInbox, RawPerson, RawUsage, SiteCounts } from "./types";

const MIGRATION = "20261215000000_admin_board.sql";

export const FOUNDER_ONLY = new AppError(403, "FOUNDER_ONLY", "This page is for the person running Creative Companion.");

export type Db = SupabaseStorage["db"];

/** The signed-in founder's own database client, or throws. Locally, null (the sample is used). */
export async function adminDb(): Promise<Db | null> {
  if (!(await isFounder())) throw FOUNDER_ONLY;
  if (!isHosted()) return null;
  const storage = getStorage();
  if (!(storage instanceof SupabaseStorage)) throw FOUNDER_ONLY;
  return storage.db;
}

/** Calls one admin_* function with the server's key, turning its refusals into plain errors. */
export async function adminCall<T>(db: Db, fn: string, args: Record<string, unknown> = {}, migration = MIGRATION): Promise<T> {
  const key = publicKey();
  if (!key) throw new AppError(503, "ADMIN_OFF", "The admin board needs CC_DEMO_KEY on the server (docs/admin-board.md).");
  const { data, error } = await db.rpc(fn, { p_key: key, ...args });
  if (!error) return data as T;
  if (isMissingFromDatabase(error)) {
    // The board's own function may be there while a table it reads is not (the funnel's, the plans'): name that file.
    const file = missingMigration(error, migration);
    if (!file) {
      console.error(`[admin] ${fn} found the database older than it expects: ${error.message.slice(0, 200)}`);
      throw new AppError(
        503,
        "ADMIN_SETUP",
        "The admin board needs a database update: a newer database file hasn't been run. Run the files in supabase/migrations/ from 20261205000000 on, in order, in the Supabase SQL editor (each is safe to run again).",
      );
    }
    logMissingMigration(`The admin board (${fn})`, file);
    throw new AppError(503, "ADMIN_SETUP", `The admin board needs a database update: run supabase/migrations/${file} in the Supabase SQL editor, then every newer file after it, in order.`);
  }
  if (error.message.includes("cc_not_admin")) {
    throw new AppError(403, "NOT_ADMIN", "Your account isn't an admin in the database yet. In the Supabase SQL editor run: select public.make_admin('your email');");
  }
  if (error.message.includes("cc_public_key")) {
    throw new AppError(503, "ADMIN_OFF", "The server's CC_DEMO_KEY doesn't match the database (docs/deployment.md).");
  }
  console.error(`[admin] ${fn} failed: ${error.code ?? ""} ${error.message.slice(0, 200)}`);
  throw new AppError(503, "ADMIN_UNAVAILABLE", "The admin board couldn't load. Please try again in a minute.");
}

/** The landing page's visitors over the period, or null when nothing is counted. */
async function siteCounts(days: number): Promise<SiteCounts | null> {
  const report = await funnelReport(days).catch(() => null);
  if (!report) return null;
  const { site } = summarize(report);
  return site.views + site.demos + site.early > 0 ? { views: site.views, demos: site.demos, early: site.early } : null;
}

export async function loadBoard(days: number, now = Date.now()): Promise<Board> {
  const db = await adminDb();
  if (!db) {
    return buildBoard({ people: withSampleTesters(samplePeople(now)), usage: sampleUsage(days, now), site: null, feedbackOpen: localInbox(false, now).open, days, sample: true }, now);
  }
  const [people, usage, inbox, site] = await Promise.all([
    adminCall<RawPerson[]>(db, "admin_people"),
    adminCall<RawUsage>(db, "admin_usage", { p_days: days }),
    adminCall<FeedbackInbox>(db, "admin_feedback", { p_done: false, p_limit: 1 }),
    siteCounts(days),
  ]);
  return buildBoard({ people, usage, site, feedbackOpen: inbox.open, days }, now);
}

// ---- Feedback inbox --------------------------------------------------------------

/** Locally, the sample inbox remembers what you marked done until the server stops. */
const localDone = new Map<number, string | null>();

function localInbox(done: boolean, now = Date.now()): FeedbackInbox {
  const all = [...sampleFeedback(false, now).items, ...sampleFeedback(true, now).items].map((item) =>
    localDone.has(item.id) ? { ...item, doneAt: localDone.get(item.id) ?? null } : item,
  );
  const open = all.filter((i) => !i.doneAt);
  const finished = all.filter((i) => i.doneAt);
  return { open: open.length, done: finished.length, items: done ? finished : open };
}

export async function loadFeedback(done: boolean): Promise<FeedbackInbox & { sample: boolean }> {
  const db = await adminDb();
  if (!db) return { ...localInbox(done), sample: true };
  return { ...(await adminCall<FeedbackInbox>(db, "admin_feedback", { p_done: done, p_limit: 200 })), sample: false };
}

export async function markFeedback(id: number, done: boolean): Promise<void> {
  const db = await adminDb();
  if (!db) {
    localDone.set(id, done ? new Date().toISOString() : null);
    return;
  }
  await adminCall(db, "admin_feedback_done", { p_id: id, p_done: done });
}
