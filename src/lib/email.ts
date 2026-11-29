/**
 * Emails to the founder from the hosted app (testers' feedback and server
 * error alerts), sent through Resend. Server only.
 *
 * Needs three settings on the host; without them nothing is sent and the
 * app carries on as before:
 * - RESEND_API_KEY: a Resend key that can only send email.
 * - CC_EMAIL_FROM: the sender, on the domain already verified in Resend,
 *   for example "Creative Companion <app@your-domain>".
 * - CC_FOUNDER_EMAIL: where feedback and alerts go.
 */

const API = "https://api.resend.com/emails";
const TIMEOUT_MS = 4000;

export type Email = { subject: string; text: string; replyTo?: string };

export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.CC_EMAIL_FROM && process.env.CC_FOUNDER_EMAIL);
}

/** Sends a plain-text email to the founder. True when Resend accepted it. Never throws. */
export async function emailFounder(email: Email, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (!emailConfigured()) return false;
  try {
    const response = await fetcher(API, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.CC_EMAIL_FROM,
        to: [process.env.CC_FOUNDER_EMAIL],
        // One line, short: a subject can't carry extra headers this way, but keep it tidy.
        subject: email.subject.replace(/[\r\n]+/g, " ").slice(0, 150),
        text: email.text,
        ...(email.replyTo ? { reply_to: email.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) console.error(`[email] Resend refused the email: ${response.status}`);
    return response.ok;
  } catch (error) {
    console.error(`[email] Could not reach Resend: ${(error as Error).name}`);
    return false;
  }
}

/**
 * At most `limit` times per `windowMs` for each key, counted on this server
 * instance. Enough to stop a loop of errors, or a stuck button, from
 * flooding the inbox.
 */
export function rateLimiter(limit: number, windowMs: number) {
  const seen = new Map<string, number[]>();
  return (key: string, now = Date.now()): boolean => {
    const recent = (seen.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= limit) {
      seen.set(key, recent);
      return false;
    }
    recent.push(now);
    seen.set(key, recent);
    return true;
  };
}

const HOUR = 60 * 60 * 1000;
const alertOnce = rateLimiter(1, HOUR);
const alertTotal = rateLimiter(20, HOUR);

/**
 * Tells the founder a tester hit a server error: which route and what kind
 * of error, never the request or the error's text, so no shoot details,
 * notes or names leave the logs. The full line is in the Vercel logs.
 */
export async function alertServerError(where: string, kind: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (!emailConfigured()) return false;
  const key = `${where} ${kind}`;
  if (!alertOnce(key) || !alertTotal("all")) return false;
  return emailFounder(
    {
      subject: `Creative Companion: server error on ${where}`,
      text: [
        `A request to ${where} failed with ${kind}.`,
        `Time: ${new Date().toISOString()}`,
        "",
        "The error's full line is in the Vercel logs (Logs, filter on [server error]). Vercel keeps them only briefly, so look soon.",
        "You get at most one email an hour for the same error.",
      ].join("\n"),
    },
    fetcher,
  );
}
