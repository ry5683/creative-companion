import { randomUUID } from "node:crypto";
import { isMissingFromDatabase, logMissingMigration } from "../dbErrors";
import { AppError } from "../errors";
import { publicKey } from "../publicLimits";
import { LocalStorage, getStorage, isHosted } from "../storage";
import { SupabaseStorage } from "../supabaseStorage";
import { MAX_DAYS_AHEAD, MAX_WAITING, type Channel, type Platform, type PostMode, type ScheduledStatus } from "./accounts";

/**
 * Where connected accounts and the calendar are kept.
 *
 * Hosted: two tables (supabase/migrations/*_publishing.sql). The signed-in
 * person reads their own rows and changes them through the database's
 * functions, which check the plan. The server's publishing run reaches
 * everyone's due posts with the server's key.
 *
 * Locally: one file in the data folder (social/publishing.json).
 *
 * Tokens are always sealed (./seal.ts) before they get here.
 */

export interface AccountRecord {
  platform: Platform;
  accountId: string;
  name: string;
  handle: string | null;
  extra: Record<string, string>;
  /** The platform's tokens, sealed. */
  sealed: string;
  expiresAt: string | null;
  status: "ok" | "reconnect";
  connectedAt: string;
}

export interface MediaRecord {
  /** A link the platform can download the photo from (hosted), or null locally. */
  url: string | null;
  /** Where the photo is kept, for local runs. */
  key?: string;
  alt?: string;
}

/** What a post was like, for learning what works (lib/social/results.ts). */
export interface PostFeatures {
  /** Local hour and weekday (0 = Sunday) it was set to go out. */
  hour?: number;
  weekday?: number;
  chars?: number;
  hashtags?: number;
  photos?: number;
  /** "question", "statement", "quote"... how the first line opens. */
  opening?: string;
  emoji?: number;
  /** Minutes the person's clock is behind UTC, to read times back in their day. */
  tz?: number;
  /**
   * Instagram only: vendors invited as collaborators (lib/credits.ts). Not a
   * measure like the rest; kept here so the calendar needs no new column.
   */
  collaborators?: string[];
  /** Pinterest: the pin's title and where it leads. Google: where the button leads. Kept here for the same reason. */
  title?: string;
  link?: string;
  /** Google Business Profile: the update's button (lib/platforms.ts GOOGLE_BUTTONS). */
  button?: string;
}

export interface PostRecord {
  id: string;
  platform: Channel;
  mode: PostMode;
  projectId: string;
  projectName: string;
  ref: string;
  body: string;
  media: MediaRecord[];
  coverPhotoId: string | null;
  publishAt: string;
  status: ScheduledStatus;
  attempts: number;
  error: string | null;
  externalId: string | null;
  url: string | null;
  publishedAt: string | null;
  features: PostFeatures;
  results: Record<string, number> | null;
  resultsAt: string | null;
  /** When the person was told it's ready (ask and hand posts). */
  readyAt: string | null;
}

export type NewPost = Pick<PostRecord, "platform" | "mode" | "projectId" | "projectName" | "ref" | "body" | "media" | "coverPhotoId" | "publishAt" | "features">;

/** The signed-in person's accounts and calendar. */
export interface PublishStore {
  accounts(): Promise<AccountRecord[]>;
  saveAccount(account: Omit<AccountRecord, "status" | "connectedAt">): Promise<void>;
  removeAccount(platform: Platform): Promise<void>;
  saveTokens(platform: Platform, sealed: string | null, expiresAt: string | null, status: "ok" | "reconnect" | null): Promise<void>;
  posts(): Promise<PostRecord[]>;
  addPosts(posts: NewPost[]): Promise<string[]>;
  cancel(id: string): Promise<void>;
  /** Cancels a deleted shoot's posts that haven't gone out. */
  cancelProject(projectId: string): Promise<void>;
  /** A new time (and optionally new words) for a post that hasn't gone out, or another try for a failed one. */
  move(id: string, at: string, body?: string, media?: MediaRecord[]): Promise<void>;
  /** New words for a post that hasn't gone out, keeping its time and state. */
  edit(id: string, body: string): Promise<void>;
  /** Post it: an ask (or auto) post becomes due now and goes out on the next run. */
  approve(id: string, body?: string, media?: MediaRecord[]): Promise<void>;
  /** The person posted a by-hand post themselves. */
  markPosted(id: string, url: string | null): Promise<void>;
  /** This device gets notifications. */
  saveDevice(device: PushDevice): Promise<void>;
  removeDevice(endpoint: string): Promise<void>;
}

/** A browser's push address and keys (Web Push). */
export interface PushDevice {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** A due ask or hand post, now waiting for the person, with who to tell. */
export interface ReadyPost {
  post: PostRecord;
  userId: string | null;
  /** The person's sign-in email, hosted. */
  email: string | null;
  devices: PushDevice[];
  studio: boolean;
}

/** One due post, as the publishing run gets it. */
export interface DuePost {
  post: PostRecord;
  account: AccountRecord | null;
  /** The owner, hosted. */
  userId: string | null;
  /** False when the person is no longer on Studio. */
  studio: boolean;
}

export type Outcome =
  | { outcome: "published"; externalId: string; url: string | null }
  | { outcome: "retry"; error: string; retryAt: string }
  | { outcome: "failed"; error: string };

/** Everyone's due posts, for the publishing run (no one is signed in). */
export interface WorkerStore {
  claimDue(limit: number): Promise<DuePost[]>;
  finish(id: string, result: Outcome): Promise<void>;
  saveTokens(userId: string | null, platform: Platform, sealed: string | null, expiresAt: string | null, status: "ok" | "reconnect" | null): Promise<void>;
  /** Published posts whose results are due (a day after posting, then a week after), marked as read now. */
  claimResultsDue(limit: number): Promise<DuePost[]>;
  saveResults(id: string, results: Record<string, number>): Promise<void>;
  /** Due ask and hand posts, moved to "waiting" (once each), with who to tell. */
  claimReady(limit: number): Promise<ReadyPost[]>;
  /** A device whose push address stopped working. */
  forgetDevice(endpoint: string): Promise<void>;
}

/** When a post's results are read: a day after it went out, and again a week after. */
export const RESULTS_FIRST_DAYS = 1;
export const RESULTS_LAST_DAYS = 7;
/** Posts older than this are no longer read. */
export const RESULTS_STOP_DAYS = 30;

/** True when a published post's results should be read now (the same rule as claim_results_due in SQL). */
export function resultsDue(post: Pick<PostRecord, "status" | "externalId" | "publishedAt" | "resultsAt">, now = Date.now()): boolean {
  if (post.status !== "published" || !post.externalId || !post.publishedAt) return false;
  const published = Date.parse(post.publishedAt);
  const day = 86_400_000;
  if (now - published > RESULTS_STOP_DAYS * day) return false;
  if (!post.resultsAt) return now - published >= RESULTS_FIRST_DAYS * day;
  return Date.parse(post.resultsAt) < published + RESULTS_LAST_DAYS * day && now - published >= RESULTS_LAST_DAYS * day;
}

const MIGRATION = "20261210000000_publishing.sql";
export const PUBLISHING_OFF = new AppError(503, "PUBLISHING_SETUP", "Posting for you isn't switched on yet. Please try again later.");

/* ---------- Hosted ---------- */

const text = (v: unknown) => (typeof v === "string" ? v : null);

function accountFromRow(row: Record<string, unknown>): AccountRecord {
  return {
    platform: row.platform as Platform,
    accountId: String(row.account_id ?? ""),
    name: String(row.name ?? ""),
    handle: text(row.handle),
    extra: (row.extra as Record<string, string>) ?? {},
    sealed: String(row.tokens ?? ""),
    expiresAt: text(row.expires_at),
    status: row.status === "reconnect" ? "reconnect" : "ok",
    connectedAt: String(row.connected_at ?? ""),
  };
}

function postFromRow(row: Record<string, unknown>): PostRecord {
  return {
    id: String(row.id),
    platform: row.platform as Channel,
    mode: row.mode === "ask" || row.mode === "hand" ? row.mode : "auto",
    projectId: String(row.project_id ?? ""),
    projectName: String(row.project_name ?? ""),
    ref: String(row.ref ?? "social"),
    body: String(row.body ?? ""),
    media: Array.isArray(row.media) ? (row.media as MediaRecord[]) : [],
    coverPhotoId: text(row.cover_photo_id),
    publishAt: String(row.publish_at),
    status: row.status as ScheduledStatus,
    attempts: Number(row.attempts) || 0,
    error: text(row.error),
    externalId: text(row.external_id),
    url: text(row.url),
    publishedAt: text(row.published_at),
    features: (row.features as PostFeatures) ?? {},
    results: (row.results as Record<string, number> | null) ?? null,
    resultsAt: text(row.results_at),
    readyAt: text(row.ready_at),
  };
}

/** Turns a database refusal into words the person can act on. */
function refusal(fn: string, error: { code?: string; message: string }): AppError {
  if (error.message.includes("cc_needs_studio")) return new AppError(402, "NEEDS_STUDIO", "Posting for you comes with Studio.");
  if (error.message.includes("cc_schedule_limit")) {
    return new AppError(429, "SCHEDULE_LIMIT", `You have ${MAX_WAITING} posts waiting already. Let some go out first.`);
  }
  if (error.message.includes("cc_schedule_time")) {
    return new AppError(400, "BAD_TIME", `Pick a time between now and ${MAX_DAYS_AHEAD} days ahead.`);
  }
  if (isMissingFromDatabase(error)) logMissingMigration(fn, MIGRATION);
  console.error(`[publishing] ${fn} failed: ${error.code ?? ""} ${error.message.slice(0, 200)}`);
  return PUBLISHING_OFF;
}

class HostedStore implements PublishStore {
  constructor(private readonly storage: SupabaseStorage) {}

  private async rpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
    const { data, error } = await this.storage.db.rpc(fn, args);
    if (error) throw refusal(fn, error);
    return data;
  }

  async accounts(): Promise<AccountRecord[]> {
    const { data, error } = await this.storage.db.from("social_accounts").select("*").eq("user_id", this.storage.userId);
    if (error) throw refusal("social_accounts", error);
    return (data ?? []).map(accountFromRow);
  }

  async saveAccount(a: Omit<AccountRecord, "status" | "connectedAt">): Promise<void> {
    await this.rpc("save_social_account", {
      p_platform: a.platform,
      p_account_id: a.accountId,
      p_name: a.name,
      p_handle: a.handle,
      p_extra: a.extra,
      p_tokens: a.sealed,
      p_expires_at: a.expiresAt,
    });
  }

  async removeAccount(platform: Platform): Promise<void> {
    await this.rpc("remove_social_account", { p_platform: platform });
  }

  async saveTokens(platform: Platform, sealed: string | null, expiresAt: string | null, status: "ok" | "reconnect" | null): Promise<void> {
    await this.rpc("save_social_tokens", { p_platform: platform, p_tokens: sealed, p_expires_at: expiresAt, p_status: status });
  }

  async posts(): Promise<PostRecord[]> {
    // The calendar shows the last 120 days and everything ahead.
    const since = new Date(Date.now() - 120 * 86_400_000).toISOString();
    const { data, error } = await this.storage.db
      .from("scheduled_posts")
      .select("*")
      .eq("user_id", this.storage.userId)
      .gte("publish_at", since)
      .order("publish_at", { ascending: true })
      .limit(1000);
    if (error) throw refusal("scheduled_posts", error);
    return (data ?? []).map(postFromRow);
  }

  async addPosts(posts: NewPost[]): Promise<string[]> {
    const rows = posts.map((p) => ({
      platform: p.platform,
      mode: p.mode,
      project_id: p.projectId,
      project_name: p.projectName,
      ref: p.ref,
      body: p.body,
      media: p.media,
      cover_photo_id: p.coverPhotoId,
      publish_at: p.publishAt,
      features: p.features,
    }));
    const data = await this.rpc("schedule_posts", { p_posts: rows });
    return Array.isArray(data) ? data.map(String) : [];
  }

  async cancel(id: string): Promise<void> {
    await this.rpc("cancel_scheduled_post", { p_id: id });
  }

  async cancelProject(projectId: string): Promise<void> {
    await this.rpc("cancel_project_posts", { p_project: projectId });
  }

  async move(id: string, at: string, body?: string, media?: MediaRecord[]): Promise<void> {
    await this.rpc("move_scheduled_post", { p_id: id, p_at: at, p_body: body ?? null, p_media: media ?? null });
  }

  async edit(id: string, body: string): Promise<void> {
    await this.rpc("edit_scheduled_post", { p_id: id, p_body: body });
  }

  async approve(id: string, body?: string, media?: MediaRecord[]): Promise<void> {
    await this.rpc("approve_scheduled_post", { p_id: id, p_body: body ?? null, p_media: media ?? null });
  }

  async markPosted(id: string, url: string | null): Promise<void> {
    await this.rpc("mark_posted_by_hand", { p_id: id, p_url: url });
  }

  async saveDevice(device: PushDevice): Promise<void> {
    await this.rpc("save_push_subscription", { p_endpoint: device.endpoint, p_p256dh: device.p256dh, p_auth: device.auth });
  }

  async removeDevice(endpoint: string): Promise<void> {
    await this.rpc("remove_push_subscription", { p_endpoint: endpoint });
  }

}

class HostedWorker implements WorkerStore {
  constructor(private readonly key: string) {}

  private async rpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
    const { plainSupabase } = await import("../auth");
    const { data, error } = await plainSupabase().rpc(fn, { p_key: this.key, ...args });
    if (error) throw refusal(fn, error);
    return data;
  }

  async claimDue(limit: number): Promise<DuePost[]> {
    const data = await this.rpc("claim_due_posts", { p_limit: limit });
    return (Array.isArray(data) ? data : []).map((item: { post: Record<string, unknown>; account: Record<string, unknown> | null; studio: boolean }) => ({
      post: postFromRow(item.post),
      account: item.account ? accountFromRow(item.account) : null,
      userId: String(item.post.user_id),
      studio: item.studio === true,
    }));
  }

  async finish(id: string, result: Outcome): Promise<void> {
    await this.rpc("finish_scheduled_post", {
      p_id: id,
      p_outcome: result.outcome,
      p_external_id: result.outcome === "published" ? result.externalId : null,
      p_url: result.outcome === "published" ? result.url : null,
      p_error: result.outcome === "published" ? null : result.error,
      p_retry_at: result.outcome === "retry" ? result.retryAt : null,
    });
  }

  async claimResultsDue(limit: number): Promise<DuePost[]> {
    const data = await this.rpc("claim_results_due", { p_limit: limit });
    return (Array.isArray(data) ? data : []).map((item: { post: Record<string, unknown>; account: Record<string, unknown> | null }) => ({
      post: postFromRow(item.post),
      account: item.account ? accountFromRow(item.account) : null,
      userId: String(item.post.user_id),
      studio: true,
    }));
  }

  async saveResults(id: string, results: Record<string, number>): Promise<void> {
    await this.rpc("save_post_results", { p_id: id, p_results: results });
  }

  async claimReady(limit: number): Promise<ReadyPost[]> {
    const data = await this.rpc("claim_ready_posts", { p_limit: limit });
    type Item = { post: Record<string, unknown>; studio: boolean; email: unknown; devices: unknown };
    return (Array.isArray(data) ? (data as Item[]) : []).map((item) => ({
      post: postFromRow(item.post),
      userId: String(item.post.user_id),
      email: typeof item.email === "string" ? item.email : null,
      devices: readDevices(item.devices),
      studio: item.studio === true,
    }));
  }

  async forgetDevice(endpoint: string): Promise<void> {
    await this.rpc("forget_push_subscription", { p_endpoint: endpoint });
  }

  async saveTokens(userId: string | null, platform: Platform, sealed: string | null, expiresAt: string | null, status: "ok" | "reconnect" | null): Promise<void> {
    await this.rpc("server_save_social_tokens", { p_user: userId, p_platform: platform, p_tokens: sealed, p_expires_at: expiresAt, p_status: status });
  }
}

/** Devices as the database returns them, keeping only well-formed ones. */
function readDevices(value: unknown): PushDevice[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((d: Record<string, unknown>) =>
    typeof d?.endpoint === "string" && typeof d.p256dh === "string" && typeof d.auth === "string" ? [{ endpoint: d.endpoint, p256dh: d.p256dh, auth: d.auth }] : [],
  );
}

/* ---------- Local ---------- */

const FILE = "social/publishing.json";
type LocalData = { accounts: AccountRecord[]; posts: PostRecord[]; devices: PushDevice[] };

/** Statuses a post can still be changed in. */
const OPEN: ScheduledStatus[] = ["scheduled", "waiting", "failed"];

/** Local writes are queued one after another, so two requests can't overwrite each other's change. */
let queue: Promise<unknown> = Promise.resolve();

class LocalStore implements PublishStore {
  constructor(private readonly storage: LocalStorage) {}

  private async read(): Promise<LocalData> {
    const data = await this.storage.readJson<LocalData>(FILE);
    // Posts saved before modes existed went out on their own.
    const posts = (data?.posts ?? []).map((p) => ({ ...p, mode: p.mode ?? "auto", readyAt: p.readyAt ?? null }));
    return { accounts: data?.accounts ?? [], posts, devices: data?.devices ?? [] };
  }

  private change<T>(work: (data: LocalData) => T): Promise<T> {
    const run = queue.then(async () => {
      const data = await this.read();
      const result = work(data);
      await this.storage.writeJson(FILE, data);
      return result;
    });
    queue = run.catch(() => undefined);
    return run;
  }

  async accounts() {
    return (await this.read()).accounts;
  }

  async saveAccount(a: Omit<AccountRecord, "status" | "connectedAt">) {
    await this.change((d) => {
      d.accounts = d.accounts.filter((x) => x.platform !== a.platform);
      d.accounts.push({ ...a, status: "ok", connectedAt: new Date().toISOString() });
    });
  }

  async removeAccount(platform: Platform) {
    await this.change((d) => {
      d.accounts = d.accounts.filter((x) => x.platform !== platform);
    });
  }

  async saveTokens(platform: Platform, sealed: string | null, expiresAt: string | null, status: "ok" | "reconnect" | null) {
    await this.change((d) => {
      const a = d.accounts.find((x) => x.platform === platform);
      if (!a) return;
      if (sealed) {
        a.sealed = sealed;
        a.expiresAt = expiresAt;
      }
      if (status) a.status = status;
    });
  }

  async posts() {
    return (await this.read()).posts.slice().sort((a, b) => a.publishAt.localeCompare(b.publishAt));
  }

  async addPosts(posts: NewPost[]) {
    return this.change((d) => {
      const waiting = d.posts.filter((p) => p.status === "scheduled" || p.status === "waiting" || p.status === "publishing").length;
      if (waiting + posts.length > MAX_WAITING) throw refusal("schedule_posts", { message: "cc_schedule_limit" });
      const ids: string[] = [];
      for (const p of posts) {
        const id = randomUUID();
        ids.push(id);
        d.posts.push({ ...p, id, status: "scheduled", attempts: 0, error: null, externalId: null, url: null, publishedAt: null, results: null, resultsAt: null, readyAt: null });
      }
      return ids;
    });
  }

  async cancel(id: string) {
    await this.change((d) => {
      const p = d.posts.find((x) => x.id === id);
      if (p && OPEN.includes(p.status)) p.status = "canceled";
    });
  }

  async cancelProject(projectId: string) {
    await this.change((d) => {
      for (const p of d.posts) if (p.projectId === projectId && OPEN.includes(p.status)) p.status = "canceled";
    });
  }

  async move(id: string, at: string, body?: string, media?: MediaRecord[]) {
    await this.change((d) => {
      const p = d.posts.find((x) => x.id === id);
      if (!p || p.status === "published" || p.status === "publishing") return;
      Object.assign(p, { publishAt: at, status: "scheduled", attempts: 0, error: null, readyAt: null, ...(body !== undefined ? { body } : {}), ...(media ? { media } : {}) });
    });
  }

  async edit(id: string, body: string) {
    await this.change((d) => {
      const p = d.posts.find((x) => x.id === id);
      if (p && OPEN.includes(p.status)) p.body = body;
    });
  }

  async approve(id: string, body?: string, media?: MediaRecord[]) {
    await this.change((d) => {
      const p = d.posts.find((x) => x.id === id);
      if (!p || p.mode === "hand" || !OPEN.includes(p.status)) return;
      Object.assign(p, { mode: "auto", status: "scheduled", publishAt: new Date().toISOString(), attempts: 0, error: null, ...(body !== undefined ? { body } : {}), ...(media ? { media } : {}) });
    });
  }

  async markPosted(id: string, url: string | null) {
    await this.change((d) => {
      const p = d.posts.find((x) => x.id === id);
      if (!p || p.mode !== "hand" || !OPEN.includes(p.status)) return;
      Object.assign(p, { status: "published", publishedAt: new Date().toISOString(), error: null, url: url?.startsWith("https://") ? url.slice(0, 1000) : null });
    });
  }

  async saveDevice(device: PushDevice) {
    await this.change((d) => {
      d.devices = [device, ...d.devices.filter((x) => x.endpoint !== device.endpoint)].slice(0, 20);
    });
  }

  async removeDevice(endpoint: string) {
    await this.change((d) => {
      d.devices = d.devices.filter((x) => x.endpoint !== endpoint);
    });
  }

  async claimReady(limit: number): Promise<ReadyPost[]> {
    return this.change((d) => {
      const now = Date.now();
      const due = d.posts.filter((p) => p.status === "scheduled" && p.mode !== "auto" && Date.parse(p.publishAt) <= now).slice(0, limit);
      for (const p of due) Object.assign(p, { status: "waiting", readyAt: new Date(now).toISOString() });
      return due.map((post) => ({ post: { ...post }, userId: null, email: null, devices: [...d.devices], studio: true }));
    });
  }

  async claimDue(limit: number): Promise<DuePost[]> {
    return this.change((d) => {
      const now = Date.now();
      for (const p of d.posts) {
        const claimed = (p as PostRecord & { claimedAt?: number }).claimedAt ?? 0;
        if (p.status === "publishing" && now - claimed > 10 * 60_000) {
          p.status = "failed";
          p.error = "This may or may not have gone out. Check the platform, then try again here if it isn't there.";
        }
      }
      const due = d.posts.filter((p) => p.status === "scheduled" && p.mode === "auto" && Date.parse(p.publishAt) <= now).slice(0, limit);
      for (const p of due) {
        p.status = "publishing";
        p.attempts++;
        (p as PostRecord & { claimedAt?: number }).claimedAt = now;
      }
      return due.map((post) => ({ post: { ...post }, account: d.accounts.find((a) => a.platform === post.platform) ?? null, userId: null, studio: true }));
    });
  }

  async claimResultsDue(limit: number): Promise<DuePost[]> {
    return this.change((d) => {
      const now = Date.now();
      const due = d.posts.filter((p) => resultsDue(p, now)).slice(0, limit);
      for (const p of due) p.resultsAt = new Date(now).toISOString();
      return due.map((post) => ({ post: { ...post }, account: d.accounts.find((a) => a.platform === post.platform) ?? null, userId: null, studio: true }));
    });
  }

  async saveResults(id: string, results: Record<string, number>) {
    await this.change((d) => {
      const p = d.posts.find((x) => x.id === id);
      if (p && p.status === "published") Object.assign(p, { results, resultsAt: new Date().toISOString() });
    });
  }

  async finish(id: string, result: Outcome) {
    await this.change((d) => {
      const p = d.posts.find((x) => x.id === id);
      if (!p || p.status !== "publishing") return;
      if (result.outcome === "published") Object.assign(p, { status: "published", externalId: result.externalId, url: result.url, publishedAt: new Date().toISOString(), error: null });
      else if (result.outcome === "retry") Object.assign(p, { status: "scheduled", publishAt: result.retryAt, error: result.error });
      else Object.assign(p, { status: "failed", error: result.error });
    });
  }
}

/* ---------- Which one ---------- */

/** The signed-in person's accounts and calendar. */
export function publishStore(): PublishStore {
  const storage = getStorage();
  if (storage instanceof SupabaseStorage) return new HostedStore(storage);
  if (storage instanceof LocalStorage) return new LocalStore(storage);
  throw PUBLISHING_OFF;
}

/** Everyone's due posts, for the publishing run. */
export function workerStore(): WorkerStore {
  if (!isHosted()) {
    const local = new LocalStore(new LocalStorage());
    return {
      claimDue: (limit) => local.claimDue(limit),
      finish: (id, result) => local.finish(id, result),
      saveTokens: (_user, platform, sealed, expiresAt, status) => local.saveTokens(platform, sealed, expiresAt, status),
      claimResultsDue: (limit) => local.claimResultsDue(limit),
      saveResults: (id, results) => local.saveResults(id, results),
      claimReady: (limit) => local.claimReady(limit),
      forgetDevice: (endpoint) => local.removeDevice(endpoint),
    };
  }
  const key = publicKey();
  if (!key) throw PUBLISHING_OFF;
  return new HostedWorker(key);
}
