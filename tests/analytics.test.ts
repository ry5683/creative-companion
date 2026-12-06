import { afterEach, describe, expect, it } from "vitest";
import {
  funnelReport,
  median,
  recordAppEvent,
  recordSiteVisit,
  resetLocalAnalytics,
  summarize,
  trackingRefused,
  type FunnelReport,
} from "@/lib/analytics";

/**
 * The founder's Insights numbers (lib/analytics.ts). The database side,
 * including what an event can hold, is tested against the real migration
 * in supabase-rls.test.ts.
 */

afterEach(() => resetLocalAnalytics());

const visit = (headers: Record<string, string> = {}) => new Request("http://localhost/api/site-visit", { method: "POST", headers });

describe("asking not to be tracked", () => {
  it("is honored for Do Not Track and Global Privacy Control", async () => {
    expect(trackingRefused(new Headers({ dnt: "1" }))).toBe(true);
    expect(trackingRefused(new Headers({ "sec-gpc": "1" }))).toBe(true);
    expect(trackingRefused(new Headers({ dnt: "0" }))).toBe(false);
    await recordSiteVisit(visit({ dnt: "1" }), "a".repeat(32), "view");
    await recordSiteVisit(visit({ "sec-gpc": "1" }), "b".repeat(32), "view");
    const report = await funnelReport(7);
    expect(report?.site).toEqual([]);
  });
});

describe("counting the website", () => {
  it("counts each visitor once a day per step", async () => {
    for (const v of ["a", "a", "b", "c"]) await recordSiteVisit(visit(), v.repeat(32), "view");
    await recordSiteVisit(visit(), "a".repeat(32), "demo");
    await recordSiteVisit(visit(), "a".repeat(32), "early");
    const s = summarize((await funnelReport(7))!);
    expect(s.site).toEqual({ views: 3, demos: 1, early: 1, viewToEarly: 1 / 3, viewToDemo: 1 / 3 });
  });
});

describe("counting the app", () => {
  it("records events with at most one number, and active once a day", async () => {
    await recordAppEvent("active");
    await recordAppEvent("active");
    await recordAppEvent("qs_open");
    await recordAppEvent("qs_sample", 95.4);
    await recordAppEvent("qs_finish", 5);
    await recordAppEvent("approve", 1);
    await recordAppEvent("approve", 3);
    await recordAppEvent("approve_unedited", 1);
    const report = (await funnelReport(7))!;
    expect(report.app.find((r) => r.kind === "active")?.events).toBe(1);
    const s = summarize(report);
    expect(s.onboarding).toEqual({ opened: 1, finished: 1, skipped: 0, completion: 1 });
    expect(s.firstSample).toEqual({ count: 1, medianSeconds: 95 });
    expect(s.approvals).toMatchObject({ total: 2, atFirstVersion: 1, unedited: 1, firstVersionRate: 0.5, averageVersion: 2 });
    expect(s.satisfaction).toEqual({ ratings: 1, average: 5, soundsLikeMe: 1 });
  });
});

describe("summarizing a report", () => {
  const report: FunnelReport = {
    since: "2026-11-09",
    site: [
      { day: "2026-12-05", kind: "view", visitors: 120 },
      { day: "2026-12-05", kind: "demo", visitors: 30 },
      { day: "2026-12-05", kind: "early", visitors: 6 },
      { day: "2026-12-06", kind: "view", visitors: 80 },
      { day: "2026-12-06", kind: "early", visitors: 4 },
    ],
    app: [
      { day: "2026-12-05", kind: "active", people: 4, events: 4, total: 0, ones: 0 },
      { day: "2026-12-05", kind: "qs_open", people: 4, events: 4, total: 0, ones: 0 },
      { day: "2026-12-06", kind: "qs_finish", people: 3, events: 3, total: 13, ones: 0 },
      { day: "2026-12-06", kind: "approve", people: 2, events: 5, total: 8, ones: 3 },
    ],
    firstSampleSeconds: [60, 200, 90, 400],
    ratings: { "3": 1, "5": 2 },
    weeks: [{ week: "2026-11-30", active: 4, returning: 2 }],
  };

  it("works out the six measures, and leaves a rate empty when there's nothing to divide by", () => {
    const s = summarize(report);
    expect(s.site.viewToEarly).toBeCloseTo(10 / 200);
    expect(s.onboarding.completion).toBeCloseTo(3 / 4);
    expect(s.firstSample.medianSeconds).toBe(145);
    expect(s.approvals.firstVersionRate).toBeCloseTo(3 / 5);
    expect(s.approvals.averageVersion).toBeCloseTo(8 / 5);
    expect(s.satisfaction.soundsLikeMe).toBeCloseTo(2 / 3);
    expect(s.returning).toEqual([{ week: "2026-11-30", active: 4, returning: 2 }]);
    expect(s.days.map((d) => d.day)).toEqual(["2026-12-05", "2026-12-06"]);
    expect(s.days[0]).toEqual({ day: "2026-12-05", views: 120, demos: 30, early: 6, active: 4 });
    const empty = summarize({ since: "2026-12-01", site: [], app: [], firstSampleSeconds: [], ratings: {}, weeks: [] });
    expect([empty.site.viewToEarly, empty.onboarding.completion, empty.approvals.firstVersionRate, empty.satisfaction.average]).toEqual([null, null, null, null]);
  });

  it("finds the median", () => {
    expect(median([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
  });
});
