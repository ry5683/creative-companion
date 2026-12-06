import { applyToAccount } from "@/lib/billing/account";
import { customerOfEvent, readCustomer, readWebhook } from "@/lib/billing/stripe";
import { checkBodySize, handle, MAX_JSON_BYTES } from "@/lib/http";

/**
 * Stripe tells the server here when a subscription starts, changes, fails
 * to renew or ends. The message is checked against the webhook's signing
 * secret, then the customer's subscriptions are read fresh from Stripe and
 * recorded on their account. Replying with an error makes Stripe try again
 * later, so nothing is lost if the database is briefly down.
 */
export const POST = handle(
  async (request: Request) => {
    checkBodySize(request, MAX_JSON_BYTES, "Too large.");
    const event = readWebhook(await request.text(), request.headers.get("stripe-signature"));
    const customerId = customerOfEvent(event);
    if (!customerId) return Response.json({ received: true });
    const found = await applyToAccount(customerId, await readCustomer(customerId));
    if (!found) console.warn(`[billing] ${event.type} for a customer no account has (${customerId})`);
    return Response.json({ received: true });
  },
  { signedOut: true },
);
