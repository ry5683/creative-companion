import { createHash, randomBytes, randomUUID } from "node:crypto";
import { requireFeature } from "../billing/plan";
import { AppError, badRequest } from "../errors";
import { getStorage, isHosted } from "../storage";
import { getProject, outgoingPhotoKey } from "../store";
import type { Project } from "../types";
import {
  API_MAX_PHOTOS,
  CAN,
  MAX_ATTEMPTS,
  PLATFORM_NAMES,
  PLATFORMS,
  checkPublishAt,
  isPlatform,
  readPlatforms,
  textProblem,
  type AccountView,
  type Platform,
  type ScheduledPost,
} from "./accounts";
import { featuresOf, readTz } from "./features";
import { bestHoursByPlatform, readResults, type MeasuredPost, type PostResults } from "./results";
import { isMockSocial, providerFor } from "./providers";
import { PlatformError, type Connection, type Tokens } from "./providers/types";
import { seal, unseal } from "./seal";
import { publishStore, workerStore, type AccountRecord, type DuePost, type MediaRecord, type NewPost, type Outcome, type PostRecord, type PublishStore } from "./store";

/**
 * Publish for you, on the server: connecting accounts, putting posts on
 * the calendar, and the run that sends what's due (/api/publish/run, every
 * minute; docs/publishing.md).
 */

/* ---------- Accounts ---------- */

export async function accountViews(): Promise<AccountView[]> {
  const mine = await publishStore()
    .accounts()
    .catch((error) => {
      // Before the migration is applied, show every platform as not connected.
      if (error instanceof AppError && error.code === "PUBLISHING_SETUP") return [] as AccountRecord[];
      throw error;
    });
  return PLATFORMS.map((platform) => {
    const a = mine.find((x) => x.platform === platform);
    return {
      platform,
      available: providerFor(platform).configured(),
      connected: !!a,
      name: a?.name ?? null,
      handle: a?.handle ?? null,
      status: a?.status ?? null,
      connectedAt: a?.connectedAt ?? null,
    };
  });
}

/** The address the platforms send people back to. Must match what's registered with each platform. */
export function redirectUri(platform: Platform, requestUrl: string): string {
  const site = process.env.CC_SITE_URL?.trim().replace(/\/+$/, "") || new URL(requestUrl).origin;
  return `${site}/api/social/callback/${platform}`;
}

/** The cookie that carries the sign-in's state and PKCE verifier from "connect" to the callback. */
export const CONNECT_COOKIE = "cc-social-connect";
const CONNECT_MINUTES = 15;

interface ConnectState {
  platform: Platform;
  state: string;
  verifier: string;
  at: number;
}

/** Where to send the person to connect a platform, and the sealed cookie that must come back with them. */
export async function startConnect(platformValue: unknown, requestUrl: string): Promise<{ url: string; cookie: string }> {
  const platform = readPlatform(platformValue);
  await requireFeature("autoPublish");
  const provider = providerFor(platform);
  if (!provider.authorizeUrl) throw badRequest(`${PLATFORM_NAMES[platform]} connects with an app password instead.`);
  if (!provider.configured()) {
    throw new AppError(503, "PLATFORM_SETUP", `${PLATFORM_NAMES[platform]} isn't set up on this app yet.`);
  }
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const url = provider.authorizeUrl({ state, redirectUri: redirectUri(platform, requestUrl), challenge });
  const cookie = await seal({ platform, state, verifier, at: Date.now() } satisfies ConnectState);
  return { url, cookie };
}

/** Finishes connecting, once the platform sends the person back. Returns the account's name. */
export async function finishConnect(
  platformValue: unknown,
  params: URLSearchParams,
  cookie: string | undefined,
  requestUrl: string,
): Promise<string> {
  const platform = readPlatform(platformValue);
  if (params.get("error")) {
    throw new AppError(400, "CONNECT_CANCELED", `${PLATFORM_NAMES[platform]} wasn't connected. You can try again any time.`);
  }
  const saved = cookie ? await unseal<ConnectState>(cookie).catch(() => null) : null;
  const code = params.get("code");
  if (
    !saved ||
    !code ||
    saved.platform !== platform ||
    saved.state !== params.get("state") ||
    Date.now() - saved.at > CONNECT_MINUTES * 60_000
  ) {
    throw new AppError(400, "CONNECT_EXPIRED", "That sign-in took too long or came from somewhere else. Please connect again.");
  }
  await requireFeature("autoPublish");
  const provider = providerFor(platform);
  if (!provider.finishConnect) throw badRequest("This platform connects another way.");
  const connection = await provider.finishConnect({ code, redirectUri: redirectUri(platform, requestUrl), verifier: saved.verifier }).catch(asAppError);
  await saveConnection(platform, connection);
  return connection.account.name;
}

/** Bluesky: connects with a handle and an app password. The password is used once and never kept. */
export async function connectWithPassword(platformValue: unknown, handle: unknown, password: unknown): Promise<AccountView[]> {
  const platform = readPlatform(platformValue);
  await requireFeature("autoPublish");
  const provider = providerFor(platform);
  if (!provider.connectWithPassword) throw badRequest(`${PLATFORM_NAMES[platform]} connects through its own sign-in page.`);
  if (typeof handle !== "string" || typeof password !== "string" || handle.length > 300 || password.length > 300) {
    throw badRequest("Type your handle and an app password.");
  }
  const connection = await provider.connectWithPassword(handle, password).catch(asAppError);
  await saveConnection(platform, connection);
  return accountViews();
}

async function saveConnection(platform: Platform, { account, tokens }: Connection): Promise<void> {
  await publishStore().saveAccount({
    platform,
    accountId: account.id.slice(0, 200),
    name: account.name.slice(0, 200),
    handle: account.handle?.slice(0, 200) ?? null,
    extra: account.extra ?? {},
    sealed: await seal(tokens),
    expiresAt: tokens.expiresAt ?? null,
  });
}

export async function disconnect(platformValue: unknown): Promise<AccountView[]> {
  await publishStore().removeAccount(readPlatform(platformValue));
  return accountViews();
}

function readPlatform(value: unknown): Platform {
  if (!isPlatform(value)) throw badRequest("Unknown platform.");
  return value;
}

/** A platform's refusal, as an error the page shows. */
function asAppError(error: unknown): never {
  if (error instanceof PlatformError) throw new AppError(error.retry ? 503 : 400, "PLATFORM_REFUSED", error.message);
  throw error;
}

/** An account's connection, with its tokens renewed first when they're close to running out. */
async function openConnection(
  account: AccountRecord,
  saveTokens: (sealed: string | null, expiresAt: string | null, status: "ok" | "reconnect" | null) => Promise<void>,
): Promise<Connection> {
  const tokens = await unseal<Tokens>(account.sealed);
  const connection: Connection = {
    account: { id: account.accountId, name: account.name, handle: account.handle, extra: account.extra },
    tokens,
  };
  const provider = providerFor(account.platform);
  try {
    const fresh = await provider.refresh(connection);
    if (fresh) {
      await saveTokens(await seal(fresh), fresh.expiresAt ?? null, "ok");
      connection.tokens = fresh;
    }
  } catch (error) {
    if (error instanceof PlatformError && error.reconnect) await saveTokens(null, null, "reconnect");
    throw error;
  }
  return connection;
}

/** The signed-in person's connection to one platform, renewed if needed (for replies and results). */
export async function connectionFor(platform: Platform, store: PublishStore = publishStore()): Promise<Connection | null> {
  const account = (await store.accounts()).find((a) => a.platform === platform && a.status === "ok");
  if (!account) return null;
  return openConnection(account, (sealed, expiresAt, status) => store.saveTokens(platform, sealed, expiresAt, status));
}

/* ---------- The calendar ---------- */

export async function calendar(): Promise<{ posts: ScheduledPost[]; accounts: AccountView[]; bestHours: ReturnType<typeof bestHoursByPlatform> }> {
  const [records, accounts] = await Promise.all([publishStore().posts(), accountViews()]);
  return {
    accounts,
    // The person's own best hours, once their results say so; "Best time" uses them.
    bestHours: bestHoursByPlatform(measured(records)),
    posts: records.map((p) => ({
      id: p.id,
      platform: p.platform,
      projectId: p.projectId,
      projectName: p.projectName,
      ref: p.ref,
      text: p.body,
      photos: p.media.length,
      coverPhotoId: p.coverPhotoId,
      publishAt: p.publishAt,
      status: p.status,
      error: p.error,
      attempts: p.attempts,
      url: p.url,
      publishedAt: p.publishedAt,
      results: readResults(p.results),
    })),
  };
}

/** Published posts that have results, for learning. */
function measured(records: PostRecord[]): MeasuredPost[] {
  return records.flatMap((p) => {
    const results = readResults(p.results);
    if (p.status !== "published" || !results || !p.publishedAt) return [];
    return [
      {
        id: p.id,
        platform: p.platform,
        projectId: p.projectId,
        projectName: p.projectName,
        text: p.body,
        url: p.url,
        coverPhotoId: p.coverPhotoId,
        publishedAt: p.publishedAt,
        features: p.features ?? {},
        results,
      },
    ];
  });
}

/** For the monthly report: when each post went out, and the ones with results. Never throws. */
export async function publishedForReport(): Promise<{ publishedAts: string[]; measured: MeasuredPost[] }> {
  try {
    const records = await publishStore().posts();
    return { publishedAts: records.filter((p) => p.status === "published" && p.publishedAt).map((p) => p.publishedAt!), measured: measured(records) };
  } catch {
    return { publishedAts: [], measured: [] };
  }
}

/** The signed-in person's published posts with results. Never throws: no results is an empty list. */
export async function measuredPosts(): Promise<MeasuredPost[]> {
  try {
    return measured(await publishStore().posts());
  } catch {
    return [];
  }
}

const MAX_PHOTOS_PER_POST = 10;

/**
 * Where the browser uploads the photos for a post, already cropped to its
 * frame. Each gets a new name, so photos for different times never mix.
 */
export async function photoTargets(projectId: unknown, count: unknown) {
  await requireFeature("autoPublish");
  if (typeof projectId !== "string") throw badRequest("Which shoot?");
  await getProject(projectId);
  const n = Number(count);
  if (!Number.isInteger(n) || n < 0 || n > MAX_PHOTOS_PER_POST) throw badRequest(`A post takes up to ${MAX_PHOTOS_PER_POST} photos.`);
  const out = [];
  for (let i = 0; i < n; i++) {
    const key = outgoingPhotoKey(projectId, randomUUID());
    out.push({ key, target: await getStorage().uploadTarget(key, "image/jpeg") });
  }
  return out;
}

export interface ScheduleRequest {
  projectId: string;
  /** Which post of the shoot: "social", or "week:<id>". */
  ref: string;
  platforms: Platform[];
  /** ISO time, or "now". */
  at: string;
  /** The words for each platform. */
  texts: Partial<Record<Platform, string>>;
  /** Keys from photoTargets(), in order, already uploaded. */
  photos: { key: string; alt?: string }[];
  /** The browser's getTimezoneOffset(). */
  tz: number;
}

export function readScheduleRequest(body: Record<string, unknown>): ScheduleRequest {
  const texts: Partial<Record<Platform, string>> = {};
  const raw = (body.texts ?? {}) as Record<string, unknown>;
  for (const p of PLATFORMS) if (typeof raw[p] === "string") texts[p] = (raw[p] as string).slice(0, 70000);
  const photos = (Array.isArray(body.photos) ? body.photos : [])
    .slice(0, MAX_PHOTOS_PER_POST)
    .map((x) => x as { key?: unknown; alt?: unknown })
    .filter((x) => typeof x.key === "string")
    .map((x) => ({ key: x.key as string, ...(typeof x.alt === "string" && x.alt.trim() ? { alt: x.alt.trim().slice(0, 1000) } : {}) }));
  return {
    projectId: typeof body.projectId === "string" ? body.projectId : "",
    ref: typeof body.ref === "string" && /^(social|week:[\w-]{1,64})$/.test(body.ref) ? body.ref : "social",
    platforms: readPlatforms(body.platforms),
    at: typeof body.at === "string" ? body.at : "",
    texts,
    photos,
    tz: readTz(body.tz),
  };
}

/** How long a photo link must last: until the post's time, plus a week of retries and late runs. */
const linkSeconds = (publishAt: string) => Math.ceil((Date.parse(publishAt) - Date.now()) / 1000) + 7 * 86_400;

/** Puts a post on the calendar for each platform picked. Returns the calendar. */
export async function schedule(request: ScheduleRequest) {
  await requireFeature("autoPublish");
  const project: Project = await getProject(request.projectId);
  if (request.platforms.length === 0) throw badRequest("Pick at least one place to post.");
  const when = request.at === "now" ? { at: new Date().toISOString() } : checkPublishAt(request.at);
  if ("error" in when) throw badRequest(when.error);

  const store = publishStore();
  const accounts = await store.accounts();
  const prefix = `uploads/${project.id}/out/`;
  for (const photo of request.photos) {
    if (!photo.key.startsWith(prefix) || !/^[\w-]+\.jpg$/.test(photo.key.slice(prefix.length))) throw badRequest("A photo wasn't prepared for this shoot.");
    if (!(await getStorage().blobSize(photo.key))) throw badRequest("A photo didn't finish uploading. Try again.");
  }

  const posts: NewPost[] = [];
  for (const platform of request.platforms) {
    const account = accounts.find((a) => a.platform === platform);
    if (!account) throw badRequest(`Connect ${PLATFORM_NAMES[platform]} first, in Settings.`);
    if (account.status === "reconnect") throw badRequest(`Connect ${PLATFORM_NAMES[platform]} again in Settings: it stopped accepting the old connection.`);
    const text = (request.texts[platform] ?? "").trim();
    const photos = request.photos.slice(0, API_MAX_PHOTOS[platform]);
    const problem = textProblem(platform, text, photos.length);
    if (problem) throw badRequest(problem);
    const media: MediaRecord[] = [];
    for (const photo of photos) {
      // Hosted, a link the platform can fetch until the post is out. Locally, the key.
      const url = isHosted() ? await getStorage().blobLink(photo.key, linkSeconds(when.at)) : null;
      if (isHosted() && !url) throw badRequest("A photo couldn't be prepared. Try again.");
      media.push({ url, key: photo.key, ...(photo.alt ? { alt: photo.alt } : {}) });
    }
    posts.push({
      platform,
      projectId: project.id,
      projectName: project.name,
      ref: request.ref,
      body: text,
      media,
      coverPhotoId: project.photos[0]?.id ?? null,
      publishAt: when.at,
      features: featuresOf(text, media.length, when.at, request.tz),
    });
  }
  await store.addPosts(posts);
  if (request.at === "now" && !isHosted()) await runPublishing(5);
  return calendar();
}

export async function cancelPost(id: unknown) {
  if (typeof id !== "string" || id.length > 64) throw badRequest("Unknown post.");
  await publishStore().cancel(id);
  return calendar();
}

/** A new time for a post (or another try for one that failed), and optionally new words. */
export async function movePost(id: unknown, at: unknown, text?: unknown) {
  if (typeof id !== "string" || id.length > 64) throw badRequest("Unknown post.");
  await requireFeature("autoPublish");
  const when = at === "now" ? { at: new Date().toISOString() } : checkPublishAt(at);
  if ("error" in when) throw badRequest(when.error);
  const store = publishStore();
  const post = (await store.posts()).find((p) => p.id === id);
  if (!post) throw badRequest("Unknown post.");
  let body: string | undefined;
  if (typeof text === "string") {
    body = text.trim();
    const problem = textProblem(post.platform, body, post.media.length);
    if (problem) throw badRequest(problem);
  }
  const media = await renewLinks(post.media, when.at);
  await store.move(id, when.at, body, media);
  if (at === "now" && !isHosted()) await runPublishing(5);
  return calendar();
}

/** Fresh photo links for a post's new time (hosted), so a moved or retried post can still fetch its photos. */
async function renewLinks(media: MediaRecord[], publishAt: string): Promise<MediaRecord[] | undefined> {
  if (!isHosted() || media.length === 0) return undefined;
  const out: MediaRecord[] = [];
  for (const m of media) {
    if (!m.key) return undefined;
    const url = await getStorage().blobLink(m.key, linkSeconds(publishAt));
    if (!url) throw badRequest("This post's photos are gone (the shoot may have been deleted). Schedule it again from the shoot.");
    out.push({ ...m, url });
  }
  return out;
}

/** Cancels a deleted shoot's posts that haven't gone out. Never stops the deletion. */
export async function cancelProjectPosts(projectId: string): Promise<void> {
  await publishStore()
    .cancelProject(projectId)
    .catch(() => undefined);
}

/* ---------- Sending what's due ---------- */

/** Minutes to wait before trying again: 5, then 15. */
const RETRY_MINUTES = [5, 15];

/** Sends one due post. Never throws: every result is an outcome. */
export async function sendOne(due: DuePost, saveTokens: (sealed: string | null, expiresAt: string | null, status: "ok" | "reconnect" | null) => Promise<void>): Promise<Outcome> {
  const { post, account } = due;
  const name = PLATFORM_NAMES[post.platform];
  if (!due.studio) return { outcome: "failed", error: "Your Studio plan had ended, so this didn't go out. Try again here once you're back on Studio." };
  if (!account) return { outcome: "failed", error: `${name} isn't connected any more. Connect it in Settings, then try again.` };
  if (account.status === "reconnect") return { outcome: "failed", error: `${name} stopped accepting the connection. Connect it again in Settings, then try again.` };
  if (!CAN[post.platform].publish) return { outcome: "failed", error: `${name} doesn't let apps post.` };
  if (post.media.some((m) => !m.url) && !isMockSocial()) {
    return { outcome: "failed", error: "Posting photos needs the online app: platforms can't reach photos on this computer." };
  }
  try {
    const connection = await openConnection(account, saveTokens);
    const published = await providerFor(post.platform).publish(connection, {
      text: post.body,
      photos: post.media.map((m) => ({ url: m.url ?? "", ...(m.alt ? { alt: m.alt } : {}) })),
    });
    return { outcome: "published", externalId: published.id, url: published.url };
  } catch (error) {
    if (error instanceof PlatformError) {
      if (error.retry && post.attempts < MAX_ATTEMPTS) {
        const minutes = RETRY_MINUTES[Math.min(post.attempts - 1, RETRY_MINUTES.length - 1)] ?? 15;
        return { outcome: "retry", error: error.message, retryAt: new Date(Date.now() + minutes * 60_000).toISOString() };
      }
      return { outcome: "failed", error: error.message };
    }
    console.error(`[publishing] ${post.platform} post ${post.id} failed: ${(error as Error).message?.slice(0, 200)}`);
    return { outcome: "failed", error: `Something went wrong sending this to ${name}. Try again, or check ${name} first.` };
  }
}

/**
 * Sends up to `limit` due posts, across everyone, one at a time. Called
 * every minute by the scheduled job (hosted) or by the open app (locally).
 * Returns how many were sent and how many didn't go out.
 */
export async function runPublishing(limit = 5): Promise<{ sent: number; failed: number; retrying: number }> {
  const worker = workerStore();
  const due = await worker.claimDue(limit);
  const tally = { sent: 0, failed: 0, retrying: 0 };
  for (const item of due) {
    const result = await sendOne(item, (sealed, expiresAt, status) => worker.saveTokens(item.userId, item.post.platform, sealed, expiresAt, status));
    await worker.finish(item.post.id, result);
    if (result.outcome === "published") tally.sent++;
    else if (result.outcome === "retry") tally.retrying++;
    else tally.failed++;
  }
  return tally;
}

/* ---------- Results ---------- */

/**
 * Reads how published posts did, a day after each went out and again a
 * week after, across everyone, a few at a time. Called after each
 * publishing run. A platform that refuses or doesn't answer is skipped
 * quietly: results are nice to have, never worth an error.
 */
export async function collectResults(limit = 10): Promise<{ read: number; skipped: number }> {
  const worker = workerStore();
  const due = await worker.claimResultsDue(limit);
  const tally = { read: 0, skipped: 0 };
  for (const { post, account, userId } of due) {
    const provider = providerFor(post.platform);
    if (!account || account.status !== "ok" || !provider.fetchResults || !CAN[post.platform].results || !post.externalId) {
      tally.skipped++;
      continue;
    }
    try {
      const connection = await openConnection(account, (sealed, expiresAt, status) => worker.saveTokens(userId, post.platform, sealed, expiresAt, status));
      const results: PostResults = await provider.fetchResults(connection, post.externalId);
      const clean = readResults(results);
      if (clean) await worker.saveResults(post.id, clean as Record<string, number>);
      tally.read++;
    } catch (error) {
      tally.skipped++;
      if (!(error instanceof PlatformError)) console.error(`[results] ${post.platform} post ${post.id}: ${(error as Error).message?.slice(0, 200)}`);
    }
  }
  return tally;
}
