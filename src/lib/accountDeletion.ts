import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "./errors";
import { getStorage, isHosted } from "./storage";
import { KIT_BUCKET, PHOTO_BUCKET, SupabaseStorage } from "./supabaseStorage";

/**
 * Deleting your whole account from inside the app, which the App Store
 * requires of any app with sign-up (docs/ios-app.md). Server only.
 *
 * In order, so a failure part-way can simply be tried again:
 * 1. a paid plan is cancelled at Stripe right away, so nobody is charged again;
 * 2. every photo, video and kit file under the person's folder is removed;
 * 3. the sign-in account is deleted, and the database removes every row
 *    that belongs to it (every table's user_id cascades).
 *
 * Needs SUPABASE_SECRET_KEY (docs/admin-board.md), like invites.
 */

const OFF = new AppError(503, "DELETE_OFF", "Deleting an account isn't set up here yet. Email us and we'll do it for you.");

export function accountDeletionAvailable(): boolean {
  return isHosted() && Boolean(process.env.SUPABASE_SECRET_KEY?.trim());
}

function adminClient(): SupabaseClient {
  const secret = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!isHosted() || !secret) throw OFF;
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", secret, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** Every file under a folder, sub-folders included. Storage lists one level at a time; folders come back without an id. */
async function filesUnder(admin: SupabaseClient, bucket: string, folder: string): Promise<string[]> {
  const found: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from(bucket).list(folder, { limit: 1000, offset });
    if (error) throw error;
    for (const item of data) {
      const path = `${folder}/${item.name}`;
      if (item.id) found.push(path);
      else found.push(...(await filesUnder(admin, bucket, path)));
    }
    if (data.length < 1000) return found;
  }
}

async function removeFolder(admin: SupabaseClient, bucket: string, folder: string): Promise<void> {
  const files = await filesUnder(admin, bucket, folder);
  for (let i = 0; i < files.length; i += 500) {
    const { error } = await admin.storage.from(bucket).remove(files.slice(i, i + 500));
    if (error) throw error;
  }
}

/** Cancels any live subscription now. Nothing to do without Stripe or a linked customer. */
async function cancelPlan(storage: SupabaseStorage): Promise<void> {
  const { data } = await storage.db.from("subscriptions").select("stripe_customer_id").eq("user_id", storage.userId).maybeSingle();
  const customer = (data as { stripe_customer_id?: unknown } | null)?.stripe_customer_id;
  if (typeof customer !== "string" || !process.env.STRIPE_SECRET_KEY?.trim()) return;
  const { stripe } = await import("./billing/stripe");
  const subs = await stripe().subscriptions.list({ customer, status: "all", limit: 20 });
  for (const sub of subs.data) {
    if (sub.status === "canceled" || sub.status === "incomplete_expired") continue;
    await stripe().subscriptions.cancel(sub.id);
  }
}

/** Deletes the signed-in person's account and everything in it. */
export async function deleteMyAccount(): Promise<void> {
  const storage = getStorage();
  if (!(storage instanceof SupabaseStorage)) throw OFF;
  const admin = adminClient();
  await cancelPlan(storage);
  await removeFolder(admin, PHOTO_BUCKET, storage.userId);
  await removeFolder(admin, KIT_BUCKET, storage.userId);
  const { error } = await admin.auth.admin.deleteUser(storage.userId);
  if (error) {
    console.error(`[account] deleteUser failed: ${error.status ?? ""} ${error.code ?? ""}`);
    throw new AppError(503, "DELETE_FAILED", "Your account couldn't be deleted just now. Please try again in a minute.");
  }
}
