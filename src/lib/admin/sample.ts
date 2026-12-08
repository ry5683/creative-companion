/**
 * A made-up admin board for running the app on your own computer, where
 * there are no accounts to count. The board says plainly that it's a
 * sample. Pure, and the people in it are fictional.
 */

import type { MoneyRow, SubscriptionRow } from "./revenue";
import type { FeedbackInbox, RawPerson, RawUsage } from "./types";

const DAY = 86_400_000;

/**
 * Locally, who you made a tester (true) or stopped (false) on the board,
 * until the server stops, so the sample answers like the real board.
 */
export const sampleTesters = new Map<string, boolean>();

/** The sample people with your tester changes applied. */
export function withSampleTesters(people: RawPerson[]): RawPerson[] {
  return people.map((p) => {
    const on = sampleTesters.get(p.id);
    if (on === undefined) return p;
    if (on) return { ...p, source: "tester", plan: "studio", grantedPlan: "tester" };
    return p.source === "tester" ? { ...p, source: "free", plan: "free", grantedPlan: null } : p;
  });
}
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

// ---- Revenue (made up) ------------------------------------------------------------


const seconds = (now: number, daysAgo: number) => Math.floor((now - daysAgo * DAY) / 1000);

/** A Creator or Studio price as Stripe would list it. */
const price = (plan: "creator" | "studio", interval: "month" | "year") => ({
  lookupKey: `${plan}_${interval === "month" ? "monthly" : "yearly"}`,
  unitAmount: (plan === "creator" ? 20 : 40) * 100 * (interval === "year" ? 10 : 1),
  interval,
  intervalCount: 1,
  quantity: 1,
});

export function sampleSubscriptions(now = Date.now()): SubscriptionRow[] {
  const sub = (p: Partial<SubscriptionRow> & Pick<SubscriptionRow, "items">, i: number): SubscriptionRow => ({
    status: "active",
    customer: `cus_Sample${i}`,
    created: seconds(now, 60 + i * 9),
    canceledAt: null,
    endedAt: null,
    cancelAtPeriodEnd: false,
    ...p,
  });
  return [
    sub({ items: [price("studio", "month")] }, 1),
    sub({ items: [price("creator", "year")] }, 2),
    sub({ items: [price("creator", "month")] }, 3),
    sub({ items: [price("studio", "month")], cancelAtPeriodEnd: true }, 4),
    sub({ items: [price("creator", "month")], status: "past_due" }, 5),
    sub({ items: [price("studio", "month")], created: seconds(now, 6) }, 6),
    sub({ items: [price("creator", "month")], status: "canceled", canceledAt: seconds(now, 12), endedAt: seconds(now, 12) }, 7),
  ];
}

/** Monthly payments for the sample subscriptions, with card fees and one refund. */
export function sampleMoney(now = Date.now()): MoneyRow[] {
  const rows: MoneyRow[] = [];
  const pay = (daysAgo: number, cents: number) => {
    const fee = Math.round(cents * 0.029) + 30;
    rows.push({ created: seconds(now, daysAgo), type: "charge", amount: cents, fee, net: cents - fee });
  };
  for (let month = 0; month < 6; month++) {
    const base = month * 30;
    pay(base + 3, 4000);
    pay(base + 8, 2000);
    if (month < 4) pay(base + 11, 4000);
    if (month < 3) pay(base + 15, 2000);
    if (month < 2) pay(base + 20, 4000);
    rows.push({ created: seconds(now, base + 25), type: "stripe_fee", amount: -Math.round(140 - month * 15), fee: 0, net: -Math.round(140 - month * 15) });
  }
  pay(170, 20000);
  rows.push({ created: seconds(now, 18), type: "refund", amount: -2000, fee: 0, net: -2000 });
  rows.push({ created: seconds(now, 40), type: "payout", amount: -9000, fee: 0, net: -9000 });
  return rows;
}
