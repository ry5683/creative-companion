import Stripe from "stripe";
import { AppError } from "../errors";
import { publicKey } from "../publicLimits";
import { atLeast, planFromLookupKey, priceLookupKey, type BillingInterval, type PlanId } from "../plans";

/**
 * Payments, through Stripe. The app never sees a card: people pay on
 * Stripe's own checkout page, change or cancel on Stripe's billing page
 * (the customer portal), and Stripe tells the server what changed by
 * webhook (POST /api/billing/webhook). Setup steps are in
 * docs/plans-and-billing.md.
 *
 * Settings (Vercel):
 *   STRIPE_SECRET_KEY      a restricted key (rk_...), or a secret key
 *   STRIPE_WEBHOOK_SECRET  the webhook endpoint's signing secret (whsec_...)
 * Prices are found by lookup key (creator_monthly, creator_yearly,
 * studio_monthly, studio_yearly), so no price ids need copying.
 */

/**
 * True when this installation can take payments: both Stripe keys are set,
 * and so is the server's key (CC_DEMO_KEY), without which a payment couldn't
 * be recorded on the account. Until then the app says plans open soon.
 */
export function billingConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim() && process.env.STRIPE_WEBHOOK_SECRET?.trim() && publicKey());
}

export const BILLING_OFF = new AppError(503, "BILLING_OFF", "Plans can't be bought here yet. Please try again later.");

let client: Stripe | null = null;

/** One Stripe client per server, made on first use (never at build time). */
export function stripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) throw BILLING_OFF;
  client ??= new Stripe(key, { maxNetworkRetries: 2, appInfo: { name: "Creative Companion" } });
  return client;
}

/** Labels our checkout sessions in Stripe's dashboard, so they can be told apart from any others. */
const INTEGRATION_ID = "cc-plans-qhwmzrtk";

/** The Stripe price for a plan and interval, found by its lookup key. */
async function priceFor(plan: Exclude<PlanId, "free">, interval: BillingInterval): Promise<string> {
  const key = priceLookupKey(plan, interval);
  const prices = await stripe().prices.list({ lookup_keys: [key], active: true, limit: 1 });
  const price = prices.data[0];
  if (!price) {
    console.error(`[billing] no active Stripe price with lookup key ${key}`);
    throw BILLING_OFF;
  }
  return price.id;
}

export interface CheckoutInput {
  userId: string;
  email: string | null;
  /** The customer already linked to this person, if any. */
  customerId: string | null;
  /** Saves a newly made customer to the person's account before checkout starts. */
  linkCustomer: (customerId: string) => Promise<void>;
  plan: Exclude<PlanId, "free">;
  interval: BillingInterval;
  /** The site's address, for the pages Stripe returns to. */
  site: string;
  /** When the free trial ends (ISO), if it's still running: the first payment waits until then. */
  trialEndsAt?: string | null;
  /** Started in the iPhone app: Stripe ends on /back-to-app, which says to tap Done (the app then reads the plan). */
  inApp?: boolean;
}

/** Where Stripe sends people when they're done: the Plan page, or in the iPhone app's Safari sheet a page that says to tap Done. */
function returnUrl(site: string, plan: "welcome" | "not-now" | "back", inApp = false): string {
  return `${site}/${inApp ? "back-to-app" : "plan"}?plan=${plan}`;
}

/** Stripe only takes a trial end at least two days away; closer than that, paying starts now. */
const MIN_TRIAL_LEFT_MS = 49 * 60 * 60 * 1000;

/** The trial's end as Stripe wants it (seconds), or undefined when there's too little left to carry over. */
export function trialEndFor(trialEndsAt: string | null | undefined, now = Date.now()): number | undefined {
  const end = trialEndsAt ? Date.parse(trialEndsAt) : NaN;
  if (!Number.isFinite(end) || end - now < MIN_TRIAL_LEFT_MS) return undefined;
  return Math.floor(end / 1000);
}

/**
 * Starts Stripe Checkout for a plan and returns its address. The customer
 * is made first and saved to the account, so the webhook can always tell
 * whose payment it is, even if the browser never comes back.
 */
export async function startCheckout(input: CheckoutInput): Promise<string> {
  let customerId = input.customerId;
  if (!customerId) {
    const customer = await stripe().customers.create(
      { ...(input.email ? { email: input.email } : {}), metadata: { user_id: input.userId } },
      // A double click makes one customer, not two.
      { idempotencyKey: `cc-customer-${input.userId}` },
    );
    customerId = customer.id;
    await input.linkCustomer(customerId);
  }
  const trialEnd = trialEndFor(input.trialEndsAt);
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    client_reference_id: input.userId,
    line_items: [{ price: await priceFor(input.plan, input.interval), quantity: 1 }],
    // Picked during the free trial: the trial days aren't lost, the first payment comes when it ends.
    subscription_data: { metadata: { user_id: input.userId }, ...(trialEnd ? { trial_end: trialEnd } : {}) },
    // Codes made in Stripe, such as the early-access discount.
    allow_promotion_codes: true,
    // Back on the Plan page, which reads the plan fresh from Stripe (it doesn't wait for the webhook).
    success_url: returnUrl(input.site, "welcome", input.inApp),
    cancel_url: returnUrl(input.site, "not-now", input.inApp),
    integration_identifier: INTEGRATION_ID,
  });
  if (!session.url) throw BILLING_OFF;
  return session.url;
}

/** Opens Stripe's billing page, where people change plan, update their card, see invoices or cancel. */
export async function startPortal(customerId: string, site: string, inApp = false): Promise<string> {
  const session = await stripe().billingPortal.sessions.create({ customer: customerId, return_url: returnUrl(site, "back", inApp) });
  return session.url;
}

/** What the account should record about one customer's subscription. */
export interface SubscriptionState {
  subscriptionId: string | null;
  plan: PlanId;
  status: string;
  interval: BillingInterval | null;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

/** Statuses in which the person keeps their paid plan. */
const KEEPS_PLAN = new Set(["active", "trialing", "past_due"]);

/** The plan one subscription pays for, from its price's lookup key. */
function describe(sub: Stripe.Subscription): SubscriptionState {
  const item = sub.items.data[0];
  const known = planFromLookupKey(item?.price.lookup_key);
  const end = item?.current_period_end;
  return {
    subscriptionId: sub.id,
    plan: known?.plan ?? "free",
    status: sub.status,
    interval: known?.interval ?? null,
    periodEnd: typeof end === "number" ? new Date(end * 1000).toISOString() : null,
    cancelAtPeriodEnd: sub.cancel_at_period_end || sub.cancel_at !== null,
  };
}

/**
 * Picks the subscription that decides a customer's plan. Someone could end
 * up with two (checking out twice in two tabs): the highest plan that is
 * still paid wins, and with none paid, the newest one is shown.
 */
export function pickSubscription(subs: Stripe.Subscription[]): SubscriptionState {
  const states = subs.map((sub) => ({ sub, state: describe(sub) }));
  const live = states.filter(({ state }) => KEEPS_PLAN.has(state.status) && state.plan !== "free");
  if (live.length > 0) {
    live.sort((a, b) => (atLeast(a.state.plan, b.state.plan) ? -1 : 1));
    return live[0].state;
  }
  const newest = [...states].sort((a, b) => b.sub.created - a.sub.created)[0];
  if (!newest) return { subscriptionId: null, plan: "free", status: "none", interval: null, periodEnd: null, cancelAtPeriodEnd: false };
  return { ...newest.state, plan: "free" };
}

/**
 * Reads a customer's subscriptions from Stripe as they are now. The
 * webhook calls this rather than trusting the event's copy, so events
 * arriving late or out of order can't leave an old state behind.
 */
export async function readCustomer(customerId: string): Promise<SubscriptionState> {
  const subs = await stripe().subscriptions.list({ customer: customerId, status: "all", limit: 20 });
  return pickSubscription(subs.data);
}

/** Checks a webhook really came from Stripe, and reads it. Throws when the signature doesn't match. */
export function readWebhook(body: string, signature: string | null): Stripe.Event {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) throw BILLING_OFF;
  if (!signature) throw new AppError(400, "BAD_SIGNATURE", "Missing Stripe signature.");
  try {
    return stripe().webhooks.constructEvent(body, signature, secret);
  } catch {
    throw new AppError(400, "BAD_SIGNATURE", "The Stripe signature didn't match.");
  }
}

/** The customer an event is about, for the events that can change a plan. */
export function customerOfEvent(event: Stripe.Event): string | null {
  const relevant = new Set([
    "checkout.session.completed",
    "customer.subscription.created",
    "customer.subscription.updated",
    "customer.subscription.deleted",
    "customer.subscription.paused",
    "customer.subscription.resumed",
    "invoice.paid",
    "invoice.payment_failed",
  ]);
  if (!relevant.has(event.type)) return null;
  const customer = (event.data.object as { customer?: unknown }).customer;
  if (typeof customer === "string") return customer;
  if (customer && typeof customer === "object" && typeof (customer as { id?: unknown }).id === "string") {
    return (customer as { id: string }).id;
  }
  return null;
}

/** Only these plans can be bought. */
export function readPaidPlan(value: unknown): Exclude<PlanId, "free"> | null {
  return value === "creator" || value === "studio" ? value : null;
}
