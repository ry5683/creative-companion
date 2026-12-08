/**
 * The admin board's Invites section, server side. Server only.
 *
 * Same two locks as the rest of the board (./server): the founder's account
 * in the app, and an admin's own session plus the server's key in the
 * database. Approving makes the account and emails the invitation
 * (../letIn), then records the decision.
 *
 * Locally there are no accounts, so the section shows a made-up sample that
 * remembers what you do until the server stops.
 */

import { randomInt } from "node:crypto";
import { badRequest } from "../errors";
import { letIn, letInConfigured } from "../letIn";
import { adminCall, adminDb } from "./server";
import { sampleTesters } from "./sample";
import type { AccessRequest, InviteCode, InvitesView, TesterRequest } from "./invites";

const MIGRATION = "20261216000000_invites.sql";
const DAY = 86_400_000;

/** Letters people can't mix up when reading a code aloud (no O/0, I/1/L). */
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** A fresh code to share, such as "CC-7KQ4-M2XD". Unpredictable, so it can't be guessed. */
export function makeCode(): string {
  const part = () => Array.from({ length: 4 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");
  return `CC-${part()}-${part()}`;
}

/** Splits the database's lists into what the section shows. Pure, for tests. */
export function invitesView(input: {
  waiting: { waiting: number; items: AccessRequest[] };
  approved: AccessRequest[];
  declined: AccessRequest[];
  codes: InviteCode[];
  testers: TesterRequest[];
  oneTap: boolean;
  sample: boolean;
}): InvitesView {
  const decided = [...input.approved, ...input.declined]
    .sort((a, b) => Date.parse(b.decidedAt ?? b.lastAt) - Date.parse(a.decidedAt ?? a.lastAt))
    .slice(0, 30);
  return {
    sample: input.sample,
    oneTap: input.oneTap,
    waiting: input.waiting.waiting,
    requests: input.waiting.items,
    decided,
    codes: input.codes,
    testers: input.testers,
  };
}

export async function loadInvites(now = Date.now()): Promise<InvitesView> {
  const db = await adminDb();
  if (!db) return local(now).view();
  const call = <T>(fn: string, args: Record<string, unknown> = {}) => adminCall<T>(db, fn, args, MIGRATION);
  const [waiting, approved, declined, codes, testers] = await Promise.all([
    call<{ waiting: number; items: AccessRequest[] }>("admin_requests", { p_status: "waiting" }),
    call<{ items: AccessRequest[] }>("admin_requests", { p_status: "approved" }),
    call<{ items: AccessRequest[] }>("admin_requests", { p_status: "declined" }),
    call<InviteCode[]>("admin_codes"),
    call<TesterRequest[]>("admin_tester_requests"),
  ]);
  return invitesView({
    waiting,
    approved: approved.items,
    declined: declined.items,
    codes,
    testers,
    oneTap: letInConfigured(),
    sample: false,
  });
}

/** Approve: make the account, email the invitation, then remember. Also how the founder invites any email directly. */
export async function approve(email: string, site: string): Promise<{ emailed: boolean }> {
  const db = await adminDb();
  if (!db) return local().decide(email, true);
  const { emailed } = await letIn(email, site);
  await adminCall(db, "admin_decide_request", { p_email: email, p_approve: true }, MIGRATION);
  return { emailed };
}

/** Decline: nothing is sent. They stay off the list of people waiting. */
export async function decline(email: string): Promise<void> {
  const db = await adminDb();
  if (!db) {
    local().decide(email, false);
    return;
  }
  await adminCall(db, "admin_decide_request", { p_email: email, p_approve: false }, MIGRATION);
}

export async function createCode(input: { code: string; label: string | null; maxUses: number; expiresInDays: number | null }): Promise<void> {
  const expiresAt = input.expiresInDays ? new Date(Date.now() + input.expiresInDays * DAY).toISOString() : null;
  const db = await adminDb();
  if (!db) {
    local().addCode({ ...input, expiresAt });
    return;
  }
  const saved = await adminCall<boolean>(
    db,
    "admin_save_code",
    { p_code: input.code, p_label: input.label, p_max_uses: input.maxUses, p_expires_at: expiresAt },
    MIGRATION,
  );
  if (!saved) throw badRequest("That code is already used. Pick another.");
}

export async function setCodeActive(code: string, active: boolean): Promise<void> {
  const db = await adminDb();
  if (!db) {
    local().codeActive(code, active);
    return;
  }
  await adminCall(db, "admin_code_active", { p_code: code, p_active: active }, MIGRATION);
}

/** Makes someone a tester, or stops. Answers their request if they made one. */
export async function setTester(userId: string, on: boolean): Promise<void> {
  const db = await adminDb();
  if (!db) {
    local().tester(userId, on);
    return;
  }
  await adminCall(db, "admin_set_tester", { p_user: userId, p_on: on }, MIGRATION);
}

// ---- The local sample ----------------------------------------------------------

type Local = ReturnType<typeof makeLocal>;
let localState: Local | null = null;

function local(now = Date.now()): Local {
  localState ??= makeLocal(now);
  return localState;
}

/** Fictional people and codes, for running the app on your own computer. */
function makeLocal(now: number) {
  const at = (daysAgo: number) => new Date(now - daysAgo * DAY).toISOString();
  const request = (email: string, source: AccessRequest["source"], daysAgo: number, extra: Partial<AccessRequest> = {}): AccessRequest => ({
    email,
    source,
    note: null,
    code: null,
    firstAt: at(daysAgo),
    lastAt: at(daysAgo),
    attempts: 1,
    status: "waiting",
    decidedAt: null,
    hasAccount: false,
    ...extra,
  });
  const requests: AccessRequest[] = [
    request("june@harborlightphoto.com", "form", 0.1, { note: "Wedding photographer in Maine. A friend in your group showed me." }),
    request("marco.reyes@example.com", "sign_in", 0.6, { attempts: 3 }),
    request("hello@fernandfilm.co", "waitlist", 2),
    request("tess@example.com", "form", 4, { note: "I run a small product studio." }),
    request("pat@example.com", "code", 6, { status: "approved", decidedAt: at(6), code: "CC-SPRG-26QX", hasAccount: true }),
    request("spam@example.net", "sign_in", 9, { status: "declined", decidedAt: at(8) }),
  ];
  const codes: InviteCode[] = [
    { code: "CC-SPRG-26QX", label: "Spring workshop", maxUses: 25, uses: 9, expiresAt: at(-21), active: true, createdAt: at(12) },
    { code: "CC-FRND-4KMA", label: "Friends", maxUses: 5, uses: 5, expiresAt: null, active: true, createdAt: at(30) },
  ];
  const testers: TesterRequest[] = [
    { userId: "sample-4", email: "max@field.example", note: "I post every day and would love to try new things first.", requestedAt: at(1), status: "waiting", decidedAt: null },
  ];

  return {
    view(): InvitesView {
      const waiting = requests.filter((r) => r.status === "waiting");
      return invitesView({
        waiting: { waiting: waiting.length, items: waiting },
        approved: requests.filter((r) => r.status === "approved"),
        declined: requests.filter((r) => r.status === "declined"),
        codes: [...codes],
        testers: testers.filter((t) => t.status === "waiting" || Date.parse(t.decidedAt ?? "") > Date.now() - 30 * DAY),
        oneTap: true,
        sample: true,
      });
    },
    decide(email: string, yes: boolean) {
      const found = requests.find((r) => r.email === email);
      const status = yes ? "approved" : "declined";
      const decidedAt = new Date().toISOString();
      if (found) Object.assign(found, { status, decidedAt, hasAccount: yes });
      else requests.unshift(request(email, "founder", 0, { status, decidedAt, hasAccount: yes }));
      console.info(`[invites] ${yes ? "approved" : "declined"} (local sample: no account made, no email sent)`);
      return { emailed: false };
    },
    addCode(input: { code: string; label: string | null; maxUses: number; expiresAt: string | null }) {
      if (codes.some((c) => c.code === input.code)) throw badRequest("That code is already used. Pick another.");
      codes.unshift({ ...input, uses: 0, active: true, createdAt: new Date().toISOString() });
    },
    codeActive(code: string, active: boolean) {
      const found = codes.find((c) => c.code === code);
      if (found) found.active = active;
    },
    tester(userId: string, on: boolean) {
      sampleTesters.set(userId, on);
      const found = testers.find((t) => t.userId === userId);
      if (found && (found.status === "waiting" || on)) Object.assign(found, { status: on ? "approved" : "declined", decidedAt: new Date().toISOString() });
    },
  };
}
