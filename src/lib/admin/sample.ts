/**
 * A made-up admin board for running the app on your own computer, where
 * there are no accounts to count. The board says plainly that it's a
 * sample. Pure, and the people in it are fictional.
 */

import type { FeedbackInbox, RawPerson, RawUsage } from "./types";

const DAY = 86_400_000;
const iso = (now: number, daysAgo: number) => new Date(now - daysAgo * DAY).toISOString();
const day = (now: number, daysAgo: number) => iso(now, daysAgo).slice(0, 10);

function person(now: number, p: Partial<RawPerson> & Pick<RawPerson, "id" | "email" | "source">): RawPerson {
  return {
    createdAt: iso(now, 20),
    lastSignInAt: iso(now, 1),
    lastActiveDay: day(now, 1),
    signInMethods: ["email"],
    plan: "free",
    paidPlan: "free",
    status: "none",
    interval: null,
    periodEnd: null,
    cancelAtPeriodEnd: false,
    trialEndsAt: iso(now, 6),
    grantedPlan: null,
    stripeCustomerId: null,
    admin: false,
    shoots30: 0,
    shootsTotal: 0,
    approvals30: 0,
    feedback: 0,
    aiTotal: 0,
    aiToday: 0,
    ai30: [],
    ...p,
  };
}

export function samplePeople(now = Date.now()): RawPerson[] {
  return [
    person(now, {
      id: "sample-1", email: "wren@hollis.example", source: "paid", plan: "studio", paidPlan: "studio", status: "active", interval: "month",
      periodEnd: iso(now, -12), stripeCustomerId: "cus_Sample1", createdAt: iso(now, 40), signInMethods: ["email", "apple"],
      shoots30: 9, shootsTotal: 21, approvals30: 31, aiTotal: 410, aiToday: 12, feedback: 2,
      ai30: [
        { kind: "carousel", calls: 64, failed: 1, input: 520_000, output: 96_000 },
        { kind: "narrative", calls: 22, failed: 0, input: 260_000, output: 41_000 },
        { kind: "reel", calls: 14, failed: 0, input: 120_000, output: 30_000 },
        { kind: "replies", calls: 40, failed: 0, input: 90_000, output: 20_000 },
      ],
    }),
    person(now, {
      id: "sample-2", email: "bea@okafor.example", source: "paid", plan: "creator", paidPlan: "creator", status: "active", interval: "year",
      periodEnd: iso(now, -300), stripeCustomerId: "cus_Sample2", createdAt: iso(now, 33), signInMethods: ["google"],
      shoots30: 5, shootsTotal: 12, approvals30: 14, aiTotal: 160,
      ai30: [
        { kind: "carousel", calls: 30, failed: 0, input: 240_000, output: 44_000 },
        { kind: "blog", calls: 6, failed: 1, input: 70_000, output: 26_000 },
      ],
    }),
    person(now, {
      id: "sample-3", email: "studio@kestrel.example", source: "trial", plan: "studio", trialEndsAt: iso(now, -9), createdAt: iso(now, 5),
      shoots30: 2, shootsTotal: 2, approvals30: 3, aiTotal: 26, aiToday: 4,
      ai30: [{ kind: "carousel", calls: 18, failed: 0, input: 150_000, output: 27_000 }, { kind: "sample", calls: 1, failed: 0, input: 6_000, output: 900 }],
    }),
    person(now, {
      id: "sample-4", email: "max@field.example", source: "free", trialEndsAt: iso(now, 2), createdAt: iso(now, 16), lastActiveDay: day(now, 9),
      lastSignInAt: iso(now, 9), shoots30: 1, shootsTotal: 3, approvals30: 1, aiTotal: 30,
      ai30: [{ kind: "carousel", calls: 7, failed: 0, input: 60_000, output: 10_000 }],
    }),
    person(now, {
      id: "sample-5", email: "tess@tester.example", source: "tester", plan: "studio", grantedPlan: "tester", createdAt: iso(now, 25),
      shoots30: 12, shootsTotal: 30, approvals30: 40, aiTotal: 700, aiToday: 30, feedback: 5,
      ai30: [{ kind: "carousel", calls: 120, failed: 3, input: 900_000, output: 170_000 }, { kind: "act", calls: 60, failed: 0, input: 200_000, output: 15_000 }],
    }),
    person(now, { id: "sample-6", email: "new@person.example", source: "none", createdAt: iso(now, 1), lastSignInAt: null, lastActiveDay: null, trialEndsAt: null }),
  ];
}

export function sampleUsage(days: number, now = Date.now()): RawUsage {
  const span = Math.min(days, 28);
  const ai: RawUsage["ai"] = [];
  const shoots: RawUsage["shoots"] = [];
  const activeDays: RawUsage["activeDays"] = [];
  for (let d = span - 1; d >= 0; d--) {
    const wave = 1 + ((d * 7) % 5);
    ai.push({ day: day(now, d), kind: "carousel", calls: 6 + wave, failed: d % 9 === 0 ? 1 : 0, people: 3, input: 50_000 + wave * 8000, output: 9000 + wave * 1500 });
    if (d % 2 === 0) ai.push({ day: day(now, d), kind: "narrative", calls: 2 + (wave % 3), failed: 0, people: 2, input: 24_000, output: 4000 });
    if (d % 3 === 0) ai.push({ day: day(now, d), kind: "replies", calls: 5, failed: 0, people: 1, input: 9000, output: 2000 });
    if (d % 4 === 0) shoots.push({ day: day(now, d), shoots: 1 + (wave % 3), people: 1 + (wave % 2) });
    activeDays.push({ day: day(now, d), people: 2 + (wave % 3) });
  }
  return {
    since: day(now, span - 1),
    ai,
    aiPeople: { carousel: 5, narrative: 3, replies: 1 },
    shootPeople: 4,
    shoots,
    signups: [{ day: day(now, 1), accounts: 1 }, { day: day(now, 5), accounts: 1 }, { day: day(now, 16), accounts: 1 }, { day: day(now, 25), accounts: 1 }],
    events: [
      { kind: "approve", events: 89, people: 5 },
      { kind: "revise", events: 23, people: 4 },
      { kind: "qs_open", events: 3, people: 3 },
      { kind: "qs_finish", events: 2, people: 2 },
    ],
    activeDays,
    funnel: { accounts: 6, signedIn: 5, madeShoot: 5, approved: 5, cameBack: 4 },
    active: { today: 3, week: 4, month: 5 },
    siteLimit: 400,
    siteUsedToday: 46,
  };
}

export function sampleFeedback(done: boolean, now = Date.now()): FeedbackInbox {
  const open = [
    { id: 3, userId: "sample-5", email: "tess@tester.example", page: "/projects", message: "The rewrite button is hard to find on my phone.", createdAt: iso(now, 0.2), doneAt: null },
    { id: 2, userId: "sample-1", email: "wren@hollis.example", page: "/calendar", message: "Could the week planner skip Sundays? I never post then.", createdAt: iso(now, 2), doneAt: null },
  ];
  const finished = [{ id: 1, userId: "sample-1", email: "wren@hollis.example", page: "/settings", message: "Love the new colors.", createdAt: iso(now, 6), doneAt: iso(now, 5) }];
  return { open: open.length, done: finished.length, items: done ? finished : open };
}
