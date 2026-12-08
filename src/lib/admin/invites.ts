/**
 * Letting people in: the shapes the invite functions return
 * (supabase/migrations/*_invites.sql), and small pure helpers. Safe anywhere.
 *
 * Three ways in, all decided by the founder:
 * - A request (someone tried to sign in, asked for access, or joined the
 *   early-access list) that the founder approves on the admin board.
 * - An invite code the founder made and shared.
 * - The founder inviting an email directly from the board.
 * Testers are separate: a signed-in person asks, the founder says yes.
 */

/** How someone asked to get in. */
export type RequestSource = "sign_in" | "form" | "waitlist" | "code" | "founder";
export type RequestStatus = "waiting" | "approved" | "declined";

export interface AccessRequest {
  email: string;
  source: RequestSource;
  note: string | null;
  code: string | null;
  firstAt: string;
  lastAt: string;
  attempts: number;
  status: RequestStatus;
  decidedAt: string | null;
  /** True once the account exists (they were let in). */
  hasAccount: boolean;
}

export interface InviteCode {
  code: string;
  label: string | null;
  maxUses: number;
  uses: number;
  expiresAt: string | null;
  active: boolean;
  createdAt: string;
}

export interface TesterRequest {
  userId: string;
  email: string | null;
  note: string | null;
  requestedAt: string;
  status: RequestStatus;
  decidedAt: string | null;
}

/** Everything the board's Invites section shows. */
export interface InvitesView {
  sample: boolean;
  /** True when Approve can make the account and email the invitation by itself (the Supabase secret key is set, lib/letIn.ts). */
  oneTap: boolean;
  waiting: number;
  requests: AccessRequest[];
  /** Approved or declined in the last while, newest first, so a mistake can be seen. */
  decided: AccessRequest[];
  codes: InviteCode[];
  testers: TesterRequest[];
}

/** A tester request as the person who made it sees it. */
export type MyTesterRequest = "none" | RequestStatus;

/** In plain words, how someone asked. */
export function sourceLabel(source: RequestSource): string {
  switch (source) {
    case "sign_in":
      return "Tried to sign in";
    case "form":
      return "Asked for access";
    case "waitlist":
      return "Early-access list";
    case "code":
      return "Used an invite code";
    case "founder":
      return "You invited them";
  }
}

/** A code as the database keeps it (capitals, letters, digits and dashes), or null when it can't be one. */
export function normalizeCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const code = input.trim().toUpperCase().replace(/\s+/g, "-");
  return /^[A-Z0-9-]{4,32}$/.test(code) ? code : null;
}

/** Whether a code can still be used now, and if not, why in a word. */
export function codeState(code: InviteCode, now = Date.now()): "working" | "off" | "used up" | "expired" {
  if (!code.active) return "off";
  if (code.expiresAt && Date.parse(code.expiresAt) < now) return "expired";
  if (code.uses >= code.maxUses) return "used up";
  return "working";
}

/** A short note from a form: trimmed, at most 500 characters, or null. */
export function cleanNote(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const note = input.trim().slice(0, 500);
  return note || null;
}
