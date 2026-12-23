import { createHash, randomBytes, randomUUID } from "node:crypto";
import { requireFeature } from "../billing/plan";
import { MAX_COLLABS, cleanHandle, collaboratorsOf } from "../credits";
import { AppError, badRequest } from "../errors";
import { NOT_OK_MESSAGE, mayPost } from "../okToPost";
import { DEFAULT_CREATOR_ID } from "../creators";
import { getStorage, isHosted } from "../storage";
import { getProject, outgoingPhotoKey } from "../store";
import { isPublicHttps } from "../publicAddress";
import { isPhotoLink } from "../supabaseStorage";
import type { Project } from "../types";
import {
  API_MAX_PHOTOS,
  CAN,
  CHANNEL_LABELS,
  MAX_ATTEMPTS,
  PLATFORM_NAMES,
  PLATFORMS,
  checkPublishAt,
  isPlatform,
  readPlatforms,
  textProblem,
  type AccountView,
  type Channel,
  type Platform,
  type PostMode,
  type ScheduledPost,
} from "./accounts";
import { featuresOf, readTz } from "./features";
import { bestHoursByPlatform, readResults, type MeasuredPost, type PostResults } from "./results";
import { isMockSocial, providerFor } from "./providers";
import { PlatformError, type Connection, type Tokens } from "./providers/types";
import { DIRECT_POSTING, DIRECT_POSTING_OFF } from "./directPosting";
import { featureOn, platformReady } from "../readinessServer";
import { notifyReady } from "./notify";
import { seal, unseal } from "./seal";
import {
  publishStore,
  workerStore,
  type AccountRecord,
  type DuePost,
  type MediaRecord,
  type NewPost,
  type Outcome,
  type PostFeatures,
  type PostRecord,
  type PublishStore,
} from "./store";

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
  // A platform is offered only once every step it needs is done (lib/readiness.ts): approved, keys added, database ready.
  const ready = await Promise.all(PLATFORMS.map((platform) => usable(platform)));
  return PLATFORMS.map((platform, i) => {
    const a = mine.find((x) => x.platform === platform);
    return {
      platform,
      available: ready[i],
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
/** Whether people may connect a platform: every setup step done (lib/readinessServer.ts). Test runs with made-up platforms (CC_SOCIAL=mock) always may. */
async function usable(platform: Platform): Promise<boolean> {
  return isMockSocial() || platformReady(platform);
}

const notReady = (platform: Platform) => new AppError(503, "PLATFORM_SETUP", `${PLATFORM_NAMES[platform]} isn't available yet.`);

/** Shown if planning is asked for before it works end to end; the buttons for it aren't shown until then. */
const PLANNING_OFF = new AppError(503, "PLANNING_OFF", "Planning posts isn't available yet.");

export async function startConnect(platformValue: unknown, requestUrl: string): Promise<{ url: string; cookie: string }> {
  const platform = readPlatform(platformValue);
  if (!DIRECT_POSTING) throw new AppError(403, "DIRECT_POSTING_OFF", DIRECT_POSTING_OFF);
  await requireFeature("autoPublish");
  const provider = providerFor(platform);
  if (!provider.authorizeUrl) throw badRequest(`${PLATFORM_NAMES[platform]} connects with an app password instead.`);
  if (!(await usable(platform))) throw notReady(platform);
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
  if (!DIRECT_POSTING) throw new AppError(403, "DIRECT_POSTING_OFF", DIRECT_POSTING_OFF);
  await requireFeature("autoPublish");
  const provider = providerFor(platform);
  if (!provider.connectWithPassword) throw badRequest(`${PLATFORM_NAMES[platform]} connects through its own sign-in page.`);
  if (!(await usable(platform))) throw notReady(platform);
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
  const platform = readPlatform(platformValue);
  await publishStore().removeAccount(platform);
  // The posts read from it to learn the person's voice go with it.
  const { forgetPastWork } = await import("../pastWork");
  await forgetPastWork(DEFAULT_CREATOR_ID, platform);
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
      mode: p.mode,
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
    if (p.status !== "published" || !results || !p.publishedAt || !isPlatform(p.platform)) return [];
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
  /**
   * "ask": tell me when it's time, and post once I press Post it. "hand": a
   * reminder: when it's time, the photos and words come to me to post
   * through the share sheet. Otherwise (the default) it goes out on its own.
   * With direct posting off (lib/social/directPosting.ts), always "hand".
   */
  mode?: "auto" | "ask" | "hand";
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
    mode: !DIRECT_POSTING || body.mode === "hand" ? "hand" : body.mode === "ask" ? "ask" : "auto",
  };
}

/** Photos the browser uploaded for this shoot's posts, checked: the right folder, and really there. */
async function checkPhotos(projectId: string, photos: { key: string }[]): Promise<void> {
  const prefix = `uploads/${projectId}/out/`;
  for (const photo of photos) {
    if (!photo.key.startsWith(prefix) || !/^[\w-]+\.jpg$/.test(photo.key.slice(prefix.length))) throw badRequest("A photo wasn't prepared for this shoot.");
    if (!(await getStorage().blobSize(photo.key))) throw badRequest("A photo didn't finish uploading. Try again.");
  }
}

/** A photo as a post keeps it: online, a link the platform can fetch until the post is out; locally, the key. */
async function mediaFor(photo: { key: string; alt?: string }, publishAt: string): Promise<MediaRecord> {
  const url = isHosted() ? await getStorage().blobLink(photo.key, linkSeconds(publishAt)) : null;
  if (isHosted() && !url) throw badRequest("A photo couldn't be prepared. Try again.");
  return { url, key: photo.key, ...(photo.alt ? { alt: photo.alt } : {}) };
}

/** How long a photo link must last: until the post's time, plus a week of retries and late runs. */
const linkSeconds = (publishAt: string) => Math.ceil((Date.parse(publishAt) - Date.now()) / 1000) + 7 * 86_400;

/** A pin's title and link, or a Google update's button, from the shoot's social post. */
function placeExtras(platform: Platform, project: Project): Pick<PostFeatures, "title" | "link" | "button"> {
  const c = project.carousel;
  if (platform === "pinterest" && c?.pin) return { ...(c.pin.title ? { title: c.pin.title } : {}), ...(c.pin.link ? { link: c.pin.link } : {}) };
  if (platform === "google" && c?.local) return { button: c.local.button, ...(c.local.link ? { link: c.local.link } : {}) };
  return {};
}

/** Puts a post on the calendar for each platform picked. Returns the calendar. */
export async function schedule(request: ScheduleRequest) {
  await requireFeature("autoPublish");
  if (!(await featureOn("planReminders"))) throw PLANNING_OFF;
  // Pinterest and Google Business Profile need their own database step (lib/readiness.ts), reminders included.
  for (const platform of request.platforms) {
    if ((platform === "pinterest" || platform === "google") && !isMockSocial() && !(await featureOn("pinterestGoogle"))) throw notReady(platform);
  }
  const project: Project = await getProject(request.projectId);
  if (!mayPost(project)) throw new AppError(409, "NOT_OK_TO_POST", NOT_OK_MESSAGE);
  if (request.platforms.length === 0) throw badRequest("Pick at least one place to post.");
  const hand = request.mode === "hand";
  if (hand && request.at === "now") throw badRequest("To post it now, tap Post under the preview.");
  const when = request.at === "now" ? { at: new Date().toISOString() } : checkPublishAt(request.at);
  if ("error" in when) throw badRequest(when.error);

  const store = publishStore();
  const accounts = await store.accounts();
  await checkPhotos(project.id, request.photos);

  const posts: NewPost[] = [];
  for (const platform of request.platforms) {
    const account = accounts.find((a) => a.platform === platform);
    // A reminder needs no account: the person posts it themselves.
    if (!hand && !account) throw badRequest(`Connect ${PLATFORM_NAMES[platform]} first, in Settings.`);
    if (!hand && account?.status === "reconnect") throw badRequest(`Connect ${PLATFORM_NAMES[platform]} again in Settings: it stopped accepting the old connection.`);
    const text = (request.texts[platform] ?? "").trim();
    const photos = request.photos.slice(0, API_MAX_PHOTOS[platform]);
    const problem = textProblem(platform, text, photos.length);
    if (problem) throw badRequest(problem);
    const media: MediaRecord[] = [];
    for (const photo of photos) media.push(await mediaFor(photo, when.at));
    posts.push({
      platform,
      mode: hand ? "hand" : request.at === "now" ? "auto" : (request.mode ?? "auto"),
      projectId: project.id,
      projectName: project.name,
      ref: request.ref,
      body: text,
      media,
      coverPhotoId: project.photos[0]?.id ?? null,
      publishAt: when.at,
      features: {
        ...featuresOf(text, media.length, when.at, request.tz),
        ...(platform === "instagram" && collaboratorsOf(project.credits).length ? { collaborators: collaboratorsOf(project.credits) } : {}),
        ...placeExtras(platform, project),
      },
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
  if (typeof text === "string") body = checkedText(post, text);
  const media = await renewLinks(post.media, when.at);
  // "Now" on a post that asks first is the same as pressing Post it.
  if (at === "now" && post.mode === "ask") await store.approve(id, body, media);
  else await store.move(id, when.at, body, media);
  if (at === "now" && !isHosted()) await runPublishing(5);
  return calendar();
}

/** The words for a post, trimmed and checked against its platform (by-hand posts are the person's to check). */
function checkedText(post: Pick<PostRecord, "platform" | "mode" | "media">, text: string): string {
  const body = text.trim().slice(0, 70000);
  if (post.mode !== "hand" && isPlatform(post.platform)) {
    const problem = textProblem(post.platform, body, post.media.length);
    if (problem) throw badRequest(problem);
  }
  return body;
}

/** The signed-in person's post, or a 400 for one that isn't theirs or doesn't exist. */
async function ownPost(id: unknown, store: PublishStore = publishStore()): Promise<PostRecord> {
  if (typeof id !== "string" || id.length > 64) throw badRequest("Unknown post.");
  const post = (await store.posts()).find((p) => p.id === id);
  if (!post) throw badRequest("Unknown post. It may have been removed.");
  return post;
}

/** New words for a post that hasn't gone out, keeping its time (and, when it's waiting for you, keeping it waiting). */
export async function editPost(id: unknown, text: unknown) {
  await requireFeature("autoPublish");
  if (typeof text !== "string") throw badRequest("The words must be text.");
  const store = publishStore();
  const post = await ownPost(id, store);
  await store.edit(post.id, checkedText(post, text));
  return calendar();
}

/**
 * "Post it" on a post that asked first: it goes out straight away, with
 * the words as they are now (edited, if `text` is given). Locally it's
 * sent at once; online, by the every-minute run, within a minute.
 */
export async function approvePost(id: unknown, text?: unknown) {
  await requireFeature("autoPublish");
  const store = publishStore();
  const post = await ownPost(id, store);
  if (post.mode === "hand" || !isPlatform(post.platform)) throw badRequest(`${CHANNEL_LABELS[post.platform]} can't be posted to by the app. Post it yourself, then press I posted it.`);
  if (post.status === "published" || post.status === "publishing") return calendar();
  if (post.status === "canceled") throw badRequest("This post was taken off the calendar. Schedule it again from the shoot.");
  // The shoot may have been set to Don't post since (its posts are canceled then; this catches a race).
  const shoot = post.projectId ? await getProject(post.projectId).catch(() => null) : null;
  if (shoot && !mayPost(shoot)) throw new AppError(409, "NOT_OK_TO_POST", NOT_OK_MESSAGE);
  const body = typeof text === "string" ? checkedText(post, text) : undefined;
  const now = new Date().toISOString();
  await store.approve(post.id, body, await renewLinks(post.media, now));
  if (!isHosted()) await runPublishing(5);
  return calendar();
}

/** The person posted a by-hand post themselves (optionally with its link). */
export async function markPostedByHand(id: unknown, url?: unknown) {
  const store = publishStore();
  const post = await ownPost(id, store);
  if (post.mode !== "hand") throw badRequest("This post goes out by itself.");
  const link = typeof url === "string" && /^https:\/\/\S+$/.test(url.trim()) ? url.trim().slice(0, 1000) : null;
  await store.markPosted(post.id, link);
  return calendar();
}

/** How many posts are waiting for the person right now, for Home. Never throws. */
export async function waitingCount(): Promise<{ waiting: number; first: string | null }> {
  try {
    const waiting = (await publishStore().posts()).filter((p) => p.status === "waiting");
    return { waiting: waiting.length, first: waiting[0]?.id ?? null };
  } catch {
    return { waiting: 0, first: null };
  }
}

/**
 * One photo of the signed-in person's post, to preview it or download it
 * for posting by hand. Online, a short link to the stored photo; locally,
 * the photo itself.
 */
export async function postPhoto(id: unknown, index: unknown, download: boolean): Promise<Response> {
  const post = await ownPost(id);
  const n = Number(index);
  const media = Number.isInteger(n) ? post.media[n] : undefined;
  if (!media?.key || !media.key.startsWith(`uploads/${post.projectId}/out/`)) throw badRequest("That photo isn't part of this post.");
  const name = `${(post.projectName || "post").replace(/[^\w -]+/g, "").trim().slice(0, 60) || "post"} - ${CHANNEL_LABELS[post.platform]} ${n + 1}.jpg`;
  if (isHosted()) {
    const link = await getStorage().blobLink(media.key, 600, download ? name : undefined);
    if (!link) throw badRequest("This photo is gone (the shoot may have been deleted).");
    return new Response(null, { status: 302, headers: { Location: link, "Cache-Control": "private, no-store" } });
  }
  const bytes = await getStorage().readBlob(media.key);
  if (!bytes) throw badRequest("This photo is gone (the shoot may have been deleted).");
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, max-age=300",
      ...(download ? { "Content-Disposition": `attachment; filename="${name.replace(/"/g, "")}"` } : {}),
    },
  });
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

/** Takes a shoot's week-plan posts that haven't gone out off the calendar (the week was planned again or removed). Never throws. */
export async function cancelWeekPosts(projectId: string): Promise<void> {
  try {
    const store = publishStore();
    const open = (await store.posts()).filter(
      (p) => p.projectId === projectId && p.ref.startsWith("week:") && (p.status === "scheduled" || p.status === "waiting" || p.status === "failed"),
    );
    for (const p of open) await store.cancel(p.id);
  } catch {
    // Publishing isn't set up, or the calendar can't be reached: there's nothing on it to take off.
  }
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
  if (!isPlatform(post.platform) || post.mode === "hand") {
    return { outcome: "failed", error: `${CHANNEL_LABELS[post.platform]} can't be posted to by the app. Post it yourself.` };
  }
  const platform = post.platform;
  const name = PLATFORM_NAMES[platform];
  if (!due.studio) return { outcome: "failed", error: "Your Studio plan had ended, so this didn't go out. Try again here once you're back on Studio." };
  if (!account) return { outcome: "failed", error: `${name} isn't connected any more. Connect it in Settings, then try again.` };
  if (account.status === "reconnect") return { outcome: "failed", error: `${name} stopped accepting the connection. Connect it again in Settings, then try again.` };
  if (!CAN[platform].publish) return { outcome: "failed", error: `${name} doesn't let apps post.` };
  if (post.media.some((m) => !m.url) && !isMockSocial()) {
    return { outcome: "failed", error: "Posting photos needs the online app: platforms can't reach photos on this computer." };
  }
  // The calendar can be written to without the app's pages, so never fetch or pass on a "photo" from anywhere but our own storage.
  if (isHosted() && post.media.some((m) => !isPhotoLink(m.url ?? ""))) {
    return { outcome: "failed", error: "A photo for this post isn't one of yours in the app. Schedule it again from the shoot." };
  }
  try {
    const connection = await openConnection(account, saveTokens);
    const published = await providerFor(platform).publish(connection, {
      text: post.body,
      photos: post.media.map((m) => ({ url: m.url ?? "", ...(m.alt ? { alt: m.alt } : {}) })),
      ...(platform === "instagram" && Array.isArray(post.features?.collaborators)
        ? { collaborators: post.features.collaborators.map(cleanHandle).filter(Boolean).slice(0, MAX_COLLABS) }
        : {}),
      ...(post.features?.title ? { title: post.features.title } : {}),
      ...(post.features?.link ? { link: post.features.link } : {}),
      ...(post.features?.button ? { button: post.features.button } : {}),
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
    console.error(`[publishing] ${platform} post ${post.id} failed: ${(error as Error).message?.slice(0, 200)}`);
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
    const platform = item.post.platform;
    const result = await sendOne(item, async (sealed, expiresAt, status) => {
      if (isPlatform(platform)) await worker.saveTokens(item.userId, platform, sealed, expiresAt, status);
    });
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
    const platform = post.platform;
    const provider = isPlatform(platform) ? providerFor(platform) : null;
    if (!isPlatform(platform) || !provider || !account || account.status !== "ok" || !provider.fetchResults || !CAN[platform].results || !post.externalId) {
      tally.skipped++;
      continue;
    }
    try {
      const connection = await openConnection(account, (sealed, expiresAt, status) => worker.saveTokens(userId, platform, sealed, expiresAt, status));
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

/* ---------- Posts that wait for the person ---------- */

/**
 * Moves due posts that ask first, or that go out by hand, to "waiting",
 * and tells each person: a notification on their devices and an email,
 * with a preview. Called every minute with the publishing run.
 */
export async function runReady(limit = 20): Promise<{ ready: number; people: number }> {
  const worker = workerStore();
  const ready = await worker.claimReady(limit);
  if (ready.length === 0) return { ready: 0, people: 0 };
  const { people } = await notifyReady(ready, worker);
  return { ready: ready.length, people };
}

/** This device gets a notification when a post is ready. */
export async function saveDevice(body: Record<string, unknown>): Promise<void> {
  const keys = (body.keys ?? {}) as Record<string, unknown>;
  const endpoint = body.endpoint;
  if (
    !isPublicHttps(endpoint) ||
    endpoint.length > 1000 ||
    typeof keys.p256dh !== "string" ||
    typeof keys.auth !== "string" ||
    !/^[\w-]{1,200}$/.test(keys.p256dh) ||
    !/^[\w-]{1,100}$/.test(keys.auth)
  ) {
    throw badRequest("This browser's notification details didn't look right. Try turning notifications on again.");
  }
  await publishStore().saveDevice({ endpoint, p256dh: keys.p256dh, auth: keys.auth });
}

export async function removeDevice(endpoint: unknown): Promise<void> {
  if (typeof endpoint !== "string" || endpoint.length > 1000) throw badRequest("Which device?");
  await publishStore().removeDevice(endpoint);
}

/* ---------- A week plan on the calendar ---------- */

export interface WeekScheduleRequest {
  projectId: string;
  /** Ask me first (otherwise posts on connected accounts go out on their own). */
  ask: boolean;
  tz: number;
  posts: { weekPostId: string; at: string; photos: { key: string; alt?: string }[] }[];
}

export function readWeekScheduleRequest(body: Record<string, unknown>): WeekScheduleRequest {
  const posts = (Array.isArray(body.posts) ? body.posts : []).slice(0, 50).flatMap((raw) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    if (typeof item.weekPostId !== "string" || typeof item.at !== "string") return [];
    const photos = (Array.isArray(item.photos) ? item.photos : [])
      .slice(0, MAX_PHOTOS_PER_POST)
      .map((x) => (x ?? {}) as { key?: unknown; alt?: unknown })
      .filter((x) => typeof x.key === "string")
      .map((x) => ({ key: x.key as string, ...(typeof x.alt === "string" && x.alt.trim() ? { alt: x.alt.trim().slice(0, 1000) } : {}) }));
    return [{ weekPostId: item.weekPostId.slice(0, 64), at: item.at, photos }];
  });
  return { projectId: typeof body.projectId === "string" ? body.projectId : "", ask: body.ask !== false, tz: readTz(body.tz), posts };
}

/**
 * Puts a shoot's week plan on the calendar: each post at its day and time,
 * with its own words and photos. Posts for connected accounts ask first
 * (or go out on their own); TikTok, the blog and accounts that aren't
 * connected become "by hand": at their time, the person gets the photos
 * and words to post themselves. Replaces what this week put on the
 * calendar before. Posts whose time has passed are left out.
 */
export async function scheduleWeek(request: WeekScheduleRequest) {
  await requireFeature("autoPublish");
  if (!(await featureOn("planReminders"))) throw PLANNING_OFF;
  // Until their database step is done (lib/readiness.ts), Pinterest and Google Business Profile posts stay off the calendar.
  const pinterestGoogle = isMockSocial() || (await featureOn("pinterestGoogle"));
  const project: Project = await getProject(request.projectId);
  const plan = project.weekPlan;
  if (!plan) throw badRequest("Plan the week first.");
  const store = publishStore();
  const accounts = await store.accounts();
  const before = (await store.posts()).filter(
    (p) => p.projectId === project.id && p.ref.startsWith("week:") && (p.status === "scheduled" || p.status === "waiting" || p.status === "failed"),
  );

  const posts: NewPost[] = [];
  let skipped = 0;
  for (const item of request.posts) {
    const planned = plan.posts.find((p) => p.id === item.weekPostId);
    if (!planned) continue;
    const when = checkPublishAt(item.at);
    if ("error" in when) {
      skipped++;
      continue;
    }
    await checkPhotos(project.id, item.photos);
    const channel: Channel = planned.channel;
    if ((channel === "pinterest" || channel === "google") && !pinterestGoogle) continue;
    const account = isPlatform(channel) ? accounts.find((a) => a.platform === channel && a.status === "ok") : undefined;
    const text = planned.caption.trim();
    const photos = item.photos.slice(0, isPlatform(channel) ? API_MAX_PHOTOS[channel] : MAX_PHOTOS_PER_POST);
    // A post the platform would refuse (say, Instagram with no photo) comes back to the person to post by hand.
    // With direct posting off, every post comes back to the person to post through the share sheet.
    const postable = DIRECT_POSTING && isPlatform(channel) && !!account && !textProblem(channel, text, photos.length);
    const mode: PostMode = !postable ? "hand" : request.ask ? "ask" : "auto";
    const media: MediaRecord[] = [];
    for (const photo of photos) media.push(await mediaFor(photo, when.at));
    posts.push({
      platform: channel,
      mode,
      projectId: project.id,
      projectName: project.name,
      ref: `week:${planned.id}`,
      body: text,
      media,
      coverPhotoId: planned.photoIds[0] ?? project.photos[0]?.id ?? null,
      publishAt: when.at,
      features: featuresOf(text, media.length, when.at, request.tz),
    });
  }
  if (posts.length === 0) {
    throw badRequest(skipped ? "Every post in this week is already in the past. Plan it again from a later day." : "There's nothing in this week to schedule.");
  }
  await store.addPosts(posts);
  // The week's earlier posts are replaced, once the new ones are safely on the calendar.
  for (const old of before) await store.cancel(old.id);
  return { ...(await calendar()), skipped };
}
