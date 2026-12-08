/**
 * Making an account for someone the founder let in, and telling them.
 * Server only.
 *
 * Sign-ups stay off in Supabase ("Allow new users to sign up"), so nobody
 * can make an account by themselves. The app's server makes it instead,
 * with the Supabase secret key (SUPABASE_SECRET_KEY, docs/admin-board.md),
 * only after the founder approved them or they entered a working invite code.
 */

import { createClient } from "@supabase/supabase-js";
import { AppError } from "./errors";
import { emailPerson } from "./email";
import { escapeHtml, renderEmail } from "./email-design";
import { publicKey } from "./publicLimits";
import { isHosted } from "./storage";

export const LET_IN_OFF = new AppError(
  503,
  "INVITES_NEED_KEY",
  "One-tap invites need SUPABASE_SECRET_KEY on the server (docs/admin-board.md, \"Invites\").",
);

function secretKey(): string | null {
  return process.env.SUPABASE_SECRET_KEY?.trim() || null;
}

/** True when the server can make accounts: hosted, with both server keys. */
export function letInConfigured(): boolean {
  return isHosted() && Boolean(secretKey()) && Boolean(publicKey());
}

/** The site's address, with no trailing slash. */
export function siteAddress(request?: Request): string {
  const site = process.env.CC_SITE_URL ?? (request ? new URL(request.url).origin : "https://creative-companion.app");
  return site.replace(/\/+$/, "");
}

/** Supabase says this when the account is already there, which is fine: they're in either way. */
const ALREADY = /already (been )?registered|already exists|email_exists/i;

/**
 * Makes the account (its email counts as confirmed, since the founder or a
 * code vouched for it). True when it was made now, false when it was
 * already there. Throws a plain AppError when it can't be made.
 */
export async function makeAccount(email: string): Promise<boolean> {
  const secret = secretKey();
  if (!isHosted() || !secret) throw LET_IN_OFF;
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", secret, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (!error) return true;
  if (ALREADY.test(`${error.code ?? ""} ${error.message}`)) return false;
  console.error(`[invites] createUser failed: ${error.status ?? ""} ${error.code ?? ""}`);
  throw new AppError(503, "INVITE_FAILED", "The account couldn't be made just now. Please try again in a minute.");
}

/** The invitation email: you're in, here's the way to sign in. Pure, for tests. */
export function inviteEmail(email: string, site: string): { subject: string; text: string; html: string } {
  const link = `${site}/sign-in?email=${encodeURIComponent(email)}`;
  const subject = "You're in: welcome to Creative Companion";
  const text =
    `You're in. Your Creative Companion account is ready for ${email}.\n\n` +
    `Sign in here: ${link}\n\n` +
    "There's no password: you'll get a sign-in link by email each time, or you can use Apple, Google or a passkey once you're in.\n\n" +
    "You start with 14 days of Studio, free and with no card. After that you can stay on the Free plan or pick a plan.";
  const html = renderEmail({
    title: subject,
    preheader: "Your account is ready. Sign in whenever you like.",
    heading: "You're in",
    tagline: "Right beside you, every shoot.",
    blocks: [
      { kind: "text", html: `Your Creative Companion account is ready for <strong>${escapeHtml(email)}</strong>.` },
      { kind: "button", label: "Sign in", href: link },
      {
        kind: "panel",
        html: "You start with 14 days of Studio, free and with no card. After that you can stay on the Free plan, free forever, or pick a plan.",
      },
      { kind: "text", html: "There's no password: you'll get a sign-in link by email each time." },
      { kind: "fallback", href: link },
    ],
    footnote: "You got this email because you asked to join Creative Companion, or someone who runs it invited you.",
    site,
  });
  return { subject, text, html };
}

/** Makes the account and emails the invitation. `emailed` is false when the email couldn't go (the account is still made). */
export async function letIn(email: string, site: string): Promise<{ made: boolean; emailed: boolean }> {
  const made = await makeAccount(email);
  const emailed = await emailPerson(email, inviteEmail(email, site));
  return { made, emailed };
}
