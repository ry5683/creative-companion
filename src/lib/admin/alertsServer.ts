/**
 * Security alerts, server side. Server only.
 *
 * - sendAlerts: takes the alerts the database hasn't had sent yet (each is
 *   handed out once) and tells the founder: an email, and a notification
 *   on each device an admin turned notifications on for. Called by the
 *   database at once when pg_net is set up (/api/admin/alerts), and by the
 *   every-minute job either way (/api/publish/run).
 * - loadAudit / markAuditSeen: the board's Security section (admins only,
 *   the same two locks as the rest of the board, ./server).
 */

import webpush from "web-push";
import { isMissingFromDatabase, logMissingMigration } from "../dbErrors";
import { emailConfigured, emailFounder } from "../email";
import { publicKey } from "../publicLimits";
import { pushKeys } from "../social/notify";
import { isHosted } from "../storage";
import { alertEmail, alertPush, type AuditEvent, type AuditView } from "./audit";
import { adminCall, adminDb } from "./server";

const MIGRATION = "20261217000000_audit.sql";
const DAY = 86_400_000;

type Device = { endpoint: string; p256dh: string; auth: string };

/** Sends any alerts not sent yet. Returns how many there were. Never throws. */
export async function sendAlerts(site: string): Promise<{ alerts: number; emailed: boolean; pushes: number }> {
  const none = { alerts: 0, emailed: false, pushes: 0 };
  const key = publicKey();
  if (!isHosted() || !key) return none;
  try {
    const { plainSupabase } = await import("../auth");
    const { data, error } = await plainSupabase().rpc("claim_audit_alerts", { p_key: key });
    if (error) {
      if (isMissingFromDatabase(error)) logMissingMigration("Security alerts", MIGRATION);
      else console.error(`[alerts] claim_audit_alerts failed: ${error.code ?? ""} ${error.message.slice(0, 200)}`);
      return none;
    }
    const { alerts, devices } = data as { alerts: AuditEvent[]; devices: Device[] };
    if (!alerts.length) return none;
    const emailed = emailConfigured() && (await emailFounder(alertEmail(alerts, site)));
    const pushes = await pushAll(devices, alerts);
    if (!emailed && !pushes) console.error(`[alerts] ${alerts.length} security alert(s) could not be sent: set up email or notifications`);
    return { alerts: alerts.length, emailed, pushes };
  } catch (error) {
    console.error(`[alerts] failed: ${(error as Error).name}`);
    return none;
  }
}

async function pushAll(devices: Device[], alerts: AuditEvent[]): Promise<number> {
  const keys = pushKeys();
  if (!keys || !devices.length) return 0;
  const message = alertPush(alerts);
  const payload = JSON.stringify({ title: message.title, body: message.body, url: message.path, tag: message.tag });
  let sent = 0;
  await Promise.all(
    devices.map(async (device) => {
      try {
        await webpush.sendNotification(
          { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
          payload,
          { vapidDetails: keys, TTL: 24 * 3600, urgency: "high", timeout: 5000 },
        );
        sent += 1;
      } catch (error) {
        console.error(`[alerts] push failed: ${(error as { statusCode?: number }).statusCode ?? (error as Error).name}`);
      }
    }),
  );
  return sent;
}

export async function loadAudit(alertsOnly: boolean, now = Date.now()): Promise<AuditView> {
  const db = await adminDb();
  if (!db) {
    const items = sampleAudit(now).filter((e) => !alertsOnly || e.alert);
    return { sample: true, unseen: sampleAudit(now).filter((e) => e.alert && !e.seenAt).length, items };
  }
  const view = await adminCall<{ unseen: number; items: AuditEvent[] }>(db, "admin_audit", { p_alerts_only: alertsOnly, p_limit: 300 }, MIGRATION);
  return { sample: false, ...view };
}

export async function markAuditSeen(): Promise<void> {
  const db = await adminDb();
  if (!db) {
    localSeen = new Date().toISOString();
    return;
  }
  await adminCall(db, "admin_audit_seen", { p_up_to: null }, MIGRATION);
}

// ---- The local sample ----------------------------------------------------------

/** Locally, when you marked the sample's alerts as looked at. */
let localSeen: string | null = null;

function sampleAudit(now: number): AuditEvent[] {
  const at = (daysAgo: number) => new Date(now - daysAgo * DAY).toISOString();
  const event = (id: number, daysAgo: number, e: Partial<AuditEvent> & Pick<AuditEvent, "what" | "actor">): AuditEvent => ({
    id,
    at: at(daysAgo),
    subjectEmail: "max@field.example",
    detail: {},
    actorEmail: null,
    actorRole: null,
    alert: true,
    alertedAt: at(daysAgo),
    seenAt: localSeen,
    ...e,
  });
  return [
    event(6, 0.05, { what: "granted_plan", actor: "dashboard", actorRole: "postgres", detail: { from: null, to: "studio" } }),
    event(5, 0.3, { what: "sign_in_added", actor: "auth", subjectEmail: "bea@okafor.example", detail: { provider: "google" }, alert: false }),
    event(4, 1, { what: "granted_plan", actor: "founder", actorEmail: "you@example.com", subjectEmail: "tess@tester.example", detail: { from: null, to: "tester" }, alert: false }),
    event(3, 2, { what: "paid_plan", actor: "server", subjectEmail: "wren@hollis.example", detail: { from: { plan: "creator", status: "active" }, to: { plan: "studio", status: "active" } }, alert: false }),
    event(2, 3, { what: "account_made", actor: "auth", subjectEmail: "new@person.example", alert: false }),
    event(1, 9, { what: "allowance", actor: "dashboard", actorRole: "postgres", subjectEmail: null, detail: { table: "plan_limits", plan: "creator", changes: { ai_calls_per_day: { from: 40, to: 60 } } }, seenAt: at(8) }),
  ];
}
