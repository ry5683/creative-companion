import { getStorage, isHosted } from "./storage";
import { SupabaseStorage } from "./supabaseStorage";
import { publicKey } from "./publicLimits";

/**
 * Privacy-first measuring for the founder's Insights page (Phase 4 of
 * docs/plans/personalization.md). No cookies, no outside trackers, and
 * nothing anyone wrote, uploaded or typed as an email:
 *
 * - Public site visits are counted per day by a daily visitor code; the
 *   database keeps only the daily counts. Nothing records them while the
 *   landing page is being rebuilt (it was removed in December 2026; git
 *   history has it, including the daily code and the /api/site-visit beacon).
 * - Signed-in events are a name, the time and at most one number.
 * - A request with Do Not Track or Global Privacy Control is never counted.
 *
 * Recording never fails the request it's part of: errors are swallowed.
 * The database side is supabase/migrations/*_funnel.sql. Run locally, the
 * counts are kept in memory until the server stops.
 */

export type SiteKind = "view" | "demo" | "early";
export type AppKind = "active" | "qs_open" | "qs_sample" | "qs_finish" | "qs_skip" | "approve" | "approve_unedited" | "revise";

/** The report as the database returns it (funnel_report). */
export interface FunnelReport {
  since: string;
  site: { day: string; kind: SiteKind; visitors: number }[];
  /** total adds up the events' numbers; ones counts events whose number is 1 (approvals of a first version). */
  app: { day: string; kind: AppKind; people: number; events: number; total: number; ones: number }[];
  firstSampleSeconds: number[];
  ratings: Record<string, number>;
  weeks: { week: string; active: number; returning: number }[];
}

/** True when the browser asks not to be tracked (Do Not Track or Global Privacy Control). */
export function trackingRefused(headers: Headers): boolean {
  return headers.get("dnt") === "1" || headers.get("sec-gpc") === "1";
}

/** This request's headers inside a route, or none (tests, background work). */
async function requestHeaders(): Promise<Headers | null> {
  try {
    const { headers } = await import("next/headers");
    return new Headers(await headers());
  } catch {
    return null;
  }
}

const today = (now = new Date()) => now.toISOString().slice(0, 10);

// ---- Local runs: counts in memory --------------------------------------------

const memory = {
  site: new Map<string, Set<string>>(),
  app: [] as { day: string; kind: AppKind; value: number | null }[],
};

/** Clears the in-memory counts (tests). */
export function resetLocalAnalytics(): void {
  memory.site.clear();
  memory.app.length = 0;
}

function localReport(days: number, now = new Date()): FunnelReport {
  const since = new Date(now.getTime() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const site = [...memory.site.entries()]
    .map(([key, visitors]) => {
      const [day, kind] = key.split("|");
      return { day, kind: kind as SiteKind, visitors: visitors.size };
    })
    .filter((row) => row.day >= since);
  const groups = new Map<string, FunnelReport["app"][number]>();
  for (const event of memory.app.filter((e) => e.day >= since)) {
    const key = `${event.day}|${event.kind}`;
    const row = groups.get(key) ?? { day: event.day, kind: event.kind, people: 1, events: 0, total: 0, ones: 0 };
    row.events++;
    row.total += event.value ?? 0;
    if (event.value === 1) row.ones++;
    groups.set(key, row);
  }
  const ratings: Record<string, number> = {};
  for (const e of memory.app) if (e.kind === "qs_finish" && e.value && e.day >= since) ratings[e.value] = (ratings[e.value] ?? 0) + 1;
  return {
    since,
    site,
    app: [...groups.values()],
    firstSampleSeconds: memory.app.filter((e) => e.kind === "qs_sample" && e.value !== null && e.day >= since).map((e) => e.value as number),
    ratings,
    weeks: [],
  };
}

// ---- Recording ------------------------------------------------------------------

/** Counts a public-site visitor for today (landing view, demo run, early-access request). */
export async function recordSiteVisit(request: Request, visitor: string, kind: SiteKind): Promise<void> {
  if (trackingRefused(request.headers)) return;
  try {
    if (!isHosted()) {
      const key = `${today()}|${kind}`;
      memory.site.set(key, (memory.site.get(key) ?? new Set()).add(visitor));
      return;
    }
    const key = publicKey();
    if (!key) return;
    const { plainSupabase } = await import("./auth");
    const { error } = await plainSupabase().rpc("record_site_visit", { p_key: key, p_visitor: visitor, p_kind: kind });
    if (error) console.error(`[analytics] site visit not recorded: ${error.code ?? ""}`);
  } catch {
    // Measuring must never break the page.
  }
}

/** "active" is sent at most once a day per person from each server instance; the database also keeps one. */
const activeSent = new Set<string>();

/** Records an event for the signed-in person (locally, for this computer). `value` is a rating, a version or seconds. */
export async function recordAppEvent(kind: AppKind, value?: number): Promise<void> {
  try {
    const headers = await requestHeaders();
    if (headers && trackingRefused(headers)) return;
    const number = typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(100_000, Math.round(value))) : null;
    if (!isHosted()) {
      if (kind === "active" && memory.app.some((e) => e.kind === "active" && e.day === today())) return;
      memory.app.push({ day: today(), kind, value: number });
      return;
    }
    const storage = getStorage();
    if (!(storage instanceof SupabaseStorage)) return;
    if (kind === "active") {
      const key = `${storage.userId}|${today()}`;
      if (activeSent.has(key)) return;
      activeSent.add(key);
    }
    const { error } = await storage.db.rpc("record_app_event", { p_kind: kind, p_value: number });
    if (error) console.error(`[analytics] event not recorded: ${error.code ?? ""}`);
  } catch {
    // Measuring must never break the work it measures.
  }
}

/**
 * "Active today" for a signed-in person, from a route that runs outside
 * handle()'s storage (the account bar's /api/auth/me), with that person's
 * own Supabase client.
 */
export async function recordActive(client: { rpc: SupabaseStorage["db"]["rpc"] }, userId: string): Promise<void> {
  try {
    const headers = await requestHeaders();
    if (headers && trackingRefused(headers)) return;
    const key = `${userId}|${today()}`;
    if (activeSent.has(key)) return;
    activeSent.add(key);
    const { error } = await client.rpc("record_app_event", { p_kind: "active", p_value: null });
    if (error) console.error(`[analytics] event not recorded: ${error.code ?? ""}`);
  } catch {
    // Measuring must never break the page.
  }
}

// ---- Reading --------------------------------------------------------------------

/** The raw report for the last `days` days. Hosted it needs CC_DEMO_KEY. */
export async function funnelReport(days = 28): Promise<FunnelReport | null> {
  if (!isHosted()) return localReport(days);
  const key = publicKey();
  if (!key) return null;
  const { plainSupabase } = await import("./auth");
  const { data, error } = await plainSupabase().rpc("funnel_report", { p_key: key, p_days: days });
  if (error) {
    console.error(`[analytics] report failed: ${error.code ?? ""}`);
    return null;
  }
  return data as FunnelReport;
}

/** The six numbers on the Insights page, worked out from a report. A rate is null until there's something to divide by. */
export interface FunnelSummary {
  since: string;
  site: { views: number; demos: number; early: number; viewToEarly: number | null; viewToDemo: number | null };
  onboarding: { opened: number; finished: number; skipped: number; completion: number | null };
  firstSample: { count: number; medianSeconds: number | null };
  approvals: { total: number; atFirstVersion: number; unedited: number; firstVersionRate: number | null; averageVersion: number | null; revisions: number };
  returning: { week: string; active: number; returning: number }[];
  satisfaction: { ratings: number; average: number | null; soundsLikeMe: number | null };
  days: { day: string; views: number; demos: number; early: number; active: number }[];
}

const rate = (part: number, whole: number) => (whole > 0 ? part / whole : null);

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function summarize(report: FunnelReport): FunnelSummary {
  const siteTotal = (kind: SiteKind) => report.site.filter((r) => r.kind === kind).reduce((n, r) => n + r.visitors, 0);
  const events = (kind: AppKind) => report.app.filter((r) => r.kind === kind).reduce((n, r) => n + r.events, 0);
  const total = (kind: AppKind) => report.app.filter((r) => r.kind === kind).reduce((n, r) => n + r.total, 0);

  const views = siteTotal("view");
  const demos = siteTotal("demo");
  const early = siteTotal("early");

  const approvals = events("approve");
  // "approve" carries the version that was approved; version 1 means no regeneration or revision before it.
  const versionSum = total("approve");
  const atFirst = report.app.filter((r) => r.kind === "approve").reduce((n, r) => n + r.ones, 0);

  const ratings = Object.entries(report.ratings).map(([value, n]) => ({ value: Number(value), n }));
  const rated = ratings.reduce((n, r) => n + r.n, 0);
  const ratingSum = ratings.reduce((n, r) => n + r.value * r.n, 0);
  const happy = ratings.filter((r) => r.value >= 4).reduce((n, r) => n + r.n, 0);

  const dayKeys = [...new Set([...report.site.map((r) => r.day), ...report.app.map((r) => r.day)])].sort();
  return {
    since: report.since,
    site: { views, demos, early, viewToEarly: rate(early, views), viewToDemo: rate(demos, views) },
    onboarding: {
      opened: events("qs_open"),
      finished: events("qs_finish"),
      skipped: events("qs_skip"),
      completion: rate(events("qs_finish"), events("qs_open")),
    },
    firstSample: { count: report.firstSampleSeconds.length, medianSeconds: median(report.firstSampleSeconds) },
    approvals: {
      total: approvals,
      atFirstVersion: atFirst,
      unedited: events("approve_unedited"),
      firstVersionRate: rate(atFirst, approvals),
      averageVersion: approvals > 0 ? versionSum / approvals : null,
      revisions: events("revise"),
    },
    returning: report.weeks,
    satisfaction: { ratings: rated, average: rated > 0 ? ratingSum / rated : null, soundsLikeMe: rate(happy, rated) },
    days: dayKeys.map((day) => {
      const site = (kind: SiteKind) => report.site.find((r) => r.day === day && r.kind === kind)?.visitors ?? 0;
      return {
        day,
        views: site("view"),
        demos: site("demo"),
        early: site("early"),
        active: report.app.find((r) => r.day === day && r.kind === "active")?.people ?? 0,
      };
    }),
  };
}
