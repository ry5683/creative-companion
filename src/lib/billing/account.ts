import { AppError } from "../errors";
import { NATIVE_APP_AGENT } from "../nativeApp";
import { publicKey } from "../publicLimits";
import { getStorage, isHosted } from "../storage";
import { SupabaseStorage } from "../supabaseStorage";
import { currentPlan } from "./plan";
import { featureOn } from "../readinessServer";
import { BILLING_OFF, billingConfigured, readCustomer, startCheckout, startPortal, type SubscriptionState } from "./stripe";
import type { BillingInterval, PlanId } from "../plans";

/**
 * Connects Stripe to the person's account in the database: starting a
 * checkout or the billing page for the signed-in person, and recording
 * what a Stripe webhook reports. The database functions it calls need the
 * server's key (CC_DEMO_KEY), so nobody can change their own plan by
 * calling them from a browser.
 */

/** The site's own address, for the pages Stripe sends people back to. */
export function siteAddress(request: Request): string {
  const configured = process.env.CC_SITE_URL?.trim().replace(/\/+$/, "");
  return configured || new URL(request.url).origin;
}

/** True when the request comes from the iPhone app (lib/nativeApp.ts), whose Stripe pages open in a Safari sheet. */
function fromApp(request: Request): boolean {
  return request.headers.get("user-agent")?.includes(NATIVE_APP_AGENT) === true;
}

function serverKey(): string {
  const key = publicKey();
  if (!key) throw BILLING_OFF;
  return key;
}

/** The signed-in person's storage, which carries their database client and id. */
function signedIn(): SupabaseStorage {
  if (!isHosted() || !billingConfigured()) throw BILLING_OFF;
  const storage = getStorage();
  if (!(storage instanceof SupabaseStorage)) throw BILLING_OFF;
  return storage;
}

/**
 * True when Stripe says the linked customer doesn't exist. That happens to
 * anyone who checked out while Stripe was in test mode (a sandbox) once
 * the app switches to live keys: test customers don't exist in live mode.
 */
export function customerMissing(error: unknown): boolean {
  const e = error as { type?: unknown; code?: unknown } | null;
  return e?.type === "StripeInvalidRequestError" && e.code === "resource_missing";
}

/**
 * The refusal for a linked customer Stripe doesn't know. The account keeps
 * that id (the database never swaps a person's customer by itself), so the
 * founder clears it once with the SQL in the log line and the email, and
 * the next checkout makes a live customer.
 */
async function oldCustomer(customerId: string): Promise<AppError> {
  const fix = `update public.subscriptions set stripe_customer_id = null, stripe_subscription_id = null, plan = 'free', status = 'none', billing_interval = null, current_period_end = null, cancel_at_period_end = false where stripe_customer_id = '${customerId}';`;
  console.error(`[billing] Stripe has no customer ${customerId} with this key (made in test mode?). Clear it in Supabase's SQL editor: ${fix}`);
  try {
    const { alertServerError } = await import("../email");
    await alertServerError("checkout", `a Stripe customer from test mode (${customerId}). In Supabase's SQL editor run: ${fix}`);
  } catch {
    // The log line above has it too.
  }
  return new AppError(
    409,
    "OLD_BILLING",
    "Your billing was set up while payments were in test mode, so it needs a quick reset on our side. We've been told and will sort it out.",
  );
}

/** The person's linked Stripe customer, if they've been to checkout before. */
async function linkedCustomer(storage: SupabaseStorage): Promise<string | null> {
  const { data, error } = await storage.db.from("subscriptions").select("stripe_customer_id").eq("user_id", storage.userId).maybeSingle();
  if (error) throw BILLING_OFF;
  const id = (data as { stripe_customer_id?: unknown } | null)?.stripe_customer_id;
  return typeof id === "string" ? id : null;
}

/** Starts checkout for the signed-in person and returns Stripe's page. */
export async function checkoutFor(
  request: Request,
  plan: Exclude<PlanId, "free">,
  interval: BillingInterval,
  email: string | null,
): Promise<string> {
  // Checkout only once every step works, Stripe's prices included (lib/readiness.ts).
  if (!(await featureOn("payments"))) {
    console.error("[billing] checkout refused: Buying a plan isn't ready (Admin, Setup says which step is missing)");
    throw BILLING_OFF;
  }
  const storage = signedIn();
  const customerId = await linkedCustomer(storage);
  if (customerId) {
    // Already paying: changes go through the billing page, so nobody pays twice.
    const now = await readCustomer(customerId).catch(async (error: unknown) => {
      throw customerMissing(error) ? await oldCustomer(customerId) : error;
    });
    if (now.plan !== "free") return startPortal(customerId, siteAddress(request), fromApp(request));
  }
  const mine = await currentPlan().catch(() => null);
  return startCheckout({
    userId: storage.userId,
    trialEndsAt: mine?.source === "trial" ? mine.trialEndsAt : null,
    email,
    customerId,
    linkCustomer: async (id) => {
      const { error } = await storage.db.rpc("billing_link_customer", { p_key: serverKey(), p_customer: id });
      if (error) {
        console.error(`[billing] link customer failed: ${error.code ?? ""} ${error.message.slice(0, 200)}`);
        throw BILLING_OFF;
      }
    },
    plan,
    interval,
    site: siteAddress(request),
    inApp: fromApp(request),
  });
}

/** Opens the billing page for the signed-in person. */
export async function portalFor(request: Request): Promise<string> {
  const storage = signedIn();
  const customerId = await linkedCustomer(storage);
  if (!customerId) throw new AppError(404, "NO_BILLING", "There's no billing to manage yet. Pick a plan first.");
  return startPortal(customerId, siteAddress(request), fromApp(request)).catch(async (error: unknown) => {
    throw customerMissing(error) ? await oldCustomer(customerId) : error;
  });
}

/**
 * Records a customer's latest subscription state on their account. Called
 * by the webhook, which is signed out, so it uses a plain client and the
 * server's key. Returns false when no account has this customer.
 */
export async function applyToAccount(customerId: string, state: SubscriptionState): Promise<boolean> {
  const { plainSupabase } = await import("../auth");
  const { data, error } = await plainSupabase().rpc("billing_apply", {
    p_key: serverKey(),
    p_customer: customerId,
    p_subscription: state.subscriptionId,
    p_plan: state.plan,
    p_status: state.status,
    p_interval: state.interval,
    p_period_end: state.periodEnd,
    p_cancel_at_period_end: state.cancelAtPeriodEnd,
  });
  if (error) {
    console.error(`[billing] apply failed: ${error.code ?? ""} ${error.message.slice(0, 200)}`);
    // Stripe retries a webhook that fails, so the change isn't lost.
    throw new AppError(503, "BILLING_UNAVAILABLE", "Couldn't record the change.");
  }
  return data === true;
}

/**
 * Reads the signed-in person's subscription from Stripe now and records
 * it, for when they come back from checkout or the billing page. The
 * webhook does the same a moment later; doing it here too means the page
 * shows the new plan at once, even if the webhook is slow or not set up
 * yet. Returns false when there's nothing to read (never been to checkout).
 */
export async function syncMine(): Promise<boolean> {
  const storage = signedIn();
  const customerId = await linkedCustomer(storage);
  if (!customerId) return false;
  let state: SubscriptionState;
  try {
    state = await readCustomer(customerId);
  } catch (error) {
    // A customer from test mode: nothing to read (checkout explains it).
    if (customerMissing(error)) return false;
    throw error;
  }
  await applyToAccount(customerId, state);
  return true;
}
