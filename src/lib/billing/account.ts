import { AppError } from "../errors";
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
  if (!(await featureOn("payments"))) throw BILLING_OFF;
  const storage = signedIn();
  const customerId = await linkedCustomer(storage);
  if (customerId) {
    // Already paying: changes go through the billing page, so nobody pays twice.
    const now = await readCustomer(customerId);
    if (now.plan !== "free") return startPortal(customerId, siteAddress(request));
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
  });
}

/** Opens the billing page for the signed-in person. */
export async function portalFor(request: Request): Promise<string> {
  const storage = signedIn();
  const customerId = await linkedCustomer(storage);
  if (!customerId) throw new AppError(404, "NO_BILLING", "There's no billing to manage yet. Pick a plan first.");
  return startPortal(customerId, siteAddress(request));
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
  await applyToAccount(customerId, await readCustomer(customerId));
  return true;
}
