/**
 * Security alerts in plain words: what changed on someone's account, and
 * who changed it (supabase/migrations/*_audit.sql). Pure, safe anywhere.
 */

import { shortDay } from "./board";

/** Who made a change, as the database tells it apart (audit_actor). */
export type AuditActor = "founder" | "server" | "dashboard" | "auth" | "secret_key" | "account" | "other";

export interface AuditEvent {
  id: number;
  at: string;
  subject?: string | null;
  subjectEmail: string | null;
  what: string;
  detail: Record<string, unknown>;
  actor: AuditActor | string;
  actorEmail: string | null;
  actorRole: string | null;
  alert?: boolean;
  alertedAt?: string | null;
  seenAt?: string | null;
}

export interface AuditView {
  sample: boolean;
  unseen: number;
  items: AuditEvent[];
}

const PLAN_NAMES: Record<string, string> = { free: "Free", creator: "Creator", studio: "Studio", tester: "Tester" };
const PROVIDER_NAMES: Record<string, string> = { email: "Email", apple: "Apple", google: "Google", phone: "Phone" };

const planName = (value: unknown) => (typeof value === "string" ? (PLAN_NAMES[value] ?? value) : "none");
const when = (value: unknown) => (typeof value === "string" && value ? shortDay(value) : "none");
const fromTo = (detail: Record<string, unknown>) => ({ from: detail.from, to: detail.to });

/** Who did it, in plain words. */
export function actorLabel(e: Pick<AuditEvent, "actor" | "actorEmail" | "actorRole" | "what">): string {
  switch (e.actor) {
    case "founder":
      return e.actorEmail ? `You (${e.actorEmail}), on the admin board` : "You, on the admin board";
    case "server":
      return e.what === "paid_plan" ? "The app's server, after an update from Stripe" : "The app's server";
    case "dashboard":
      return "Someone in the Supabase dashboard or SQL editor";
    case "auth":
      return "Supabase's sign-in service (a sign-in, or someone using its admin tools)";
    case "secret_key":
      return "Someone using the Supabase secret key";
    case "account":
      return `Another account${e.actorEmail ? ` (${e.actorEmail})` : ""}`;
    default:
      return `An unknown connection to the database${e.actorRole ? ` (${e.actorRole})` : ""}`;
  }
}

/** What happened, in one line. */
export function eventTitle(e: Pick<AuditEvent, "what" | "detail">): string {
  const d = e.detail ?? {};
  const { from, to } = fromTo(d);
  switch (e.what) {
    case "granted_plan":
      if (to === "tester") return "Made a tester";
      if (from === "tester" && !to) return "Stopped being a tester";
      if (to) return `Given ${planName(to)} for free`;
      return `Free ${planName(from)} taken away`;
    case "trial_end":
      return `Free trial's end changed from ${when(from)} to ${when(to)}`;
    case "paid_plan": {
      const f = (from ?? {}) as Record<string, unknown>;
      const t = (to ?? {}) as Record<string, unknown>;
      return `Paid plan changed: ${planName(f.plan)} (${String(f.status ?? "none")}) to ${planName(t.plan)} (${String(t.status ?? "none")})`;
    }
    case "billing_customer":
      return "Linked to a different Stripe customer";
    case "plan_removed":
      return "Their plan record was removed";
    case "admin_added":
      return "Made an admin (can open the admin board's data)";
    case "admin_removed":
      return "No longer an admin";
    case "allowance": {
      const changes = (d.changes ?? {}) as Record<string, { from?: unknown; to?: unknown }>;
      const list = Object.entries(changes)
        .map(([k, v]) => `${k.replaceAll("_", " ")} ${String(v.from ?? "none")} to ${String(v.to ?? "none")}`)
        .join(", ");
      const where = d.table === "ai_limits" ? "the site-wide AI limits" : `the ${planName(d.plan)} plan's allowance`;
      return `Changed ${where}${list ? `: ${list}` : ""}`;
    }
    case "account_made":
      return "Account made";
    case "account_removed":
      return "Account removed";
    case "email":
      return `Email changed from ${String(from ?? "none")} to ${String(to ?? "none")}`;
    case "phone":
      return "Phone number changed";
    case "banned":
      return to ? `Blocked from signing in until ${when(to)}` : "Unblocked";
    case "password_set":
      return "A password was set (the app doesn't use passwords)";
    case "account_settings":
      return "Account roles or settings changed";
    case "sign_in_added":
      return `${PROVIDER_NAMES[String(d.provider)] ?? String(d.provider)} sign-in added`;
    case "sign_in_removed":
      return `${PROVIDER_NAMES[String(d.provider)] ?? String(d.provider)} sign-in removed`;
    default:
      return e.what.replaceAll("_", " ");
  }
}

/** The whose-account part: an email, or "Everyone" for app-wide settings. */
export function subjectLabel(e: Pick<AuditEvent, "subjectEmail" | "what">): string {
  if (e.what === "allowance") return "Everyone";
  return e.subjectEmail ?? "An account";
}

/** The founder's email about new alerts. Pure, for tests. */
export function alertEmail(alerts: AuditEvent[], site: string): { subject: string; text: string } {
  const first = alerts[0];
  const subject =
    alerts.length === 1
      ? `Security alert: ${eventTitle(first)} (${subjectLabel(first)})`
      : `Security alert: ${alerts.length} changes to accounts you didn't make`;
  const lines = alerts.map(
    (e) => `- ${subjectLabel(e)}: ${eventTitle(e)}\n  By: ${actorLabel(e)}\n  When: ${new Date(e.at).toUTCString()}`,
  );
  const text =
    `${alerts.length === 1 ? "A change was" : "These changes were"} made to Creative Companion accounts by someone other than the account's owner, and not by you on the admin board:\n\n` +
    `${lines.join("\n\n")}\n\n` +
    `If you didn't expect ${alerts.length === 1 ? "this" : "these"}, look now: ${site}/admin#security\n` +
    "If it wasn't you, change the Supabase and Vercel passwords and rotate the server keys (docs/admin-board.md, \"Security\").";
  return { subject, text };
}

/** The phone or computer notification: short. */
export function alertPush(alerts: AuditEvent[]): { title: string; body: string; path: string; tag: string } {
  const first = alerts[0];
  return {
    title: alerts.length === 1 ? "Security alert" : `${alerts.length} security alerts`,
    body: `${subjectLabel(first)}: ${eventTitle(first)}. By ${actorLabel(first).replace(/^./, (c) => c.toLowerCase())}.${alerts.length > 1 ? ` And ${alerts.length - 1} more.` : ""}`,
    path: "/admin#security",
    tag: "security",
  };
}
