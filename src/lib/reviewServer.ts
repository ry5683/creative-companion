import { createHash, randomBytes, randomUUID } from "node:crypto";
import { needsPlan } from "./billing/plan";
import { isMissingFromDatabase, logMissingMigration } from "./dbErrors";
import { DEFAULT_CREATOR_ID, getCreator } from "./creators";
import { AppError, badRequest } from "./errors";
import { frameOf } from "./postFrame";
import { publicKey } from "./publicLimits";
import { featureOn } from "./readinessServer";
import {
  MAX_COMMENT,
  MAX_NAME,
  MAX_WORDS,
  REVIEW_DAYS,
  allApproved,
  latestAnswers,
  latestWords,
  parseSnapshot,
  reviewPagePath,
  type OpenedReview,
  type ReviewAnswer,
  type ReviewPost,
  type ReviewPostId,
  type ReviewSnapshot,
  type ReviewStatus,
  type ReviewVerdict,
} from "./review";
import { LocalStorage, getStorage, isHosted } from "./storage";
import { getProject, photoKey } from "./store";
import { getSettings } from "./settings";
import { SupabaseStorage } from "./supabaseStorage";
import type { Project } from "./types";

/**
 * Client review links on the server (see lib/review.ts for the shapes).
 *
 * Hosted, links and answers live in the database
 * (supabase/migrations/*_review_links.sql). The photographer's side runs
 * with their own sign-in; the client's side is signed out, so the server
 * opens links and records answers with its key (lib/publicLimits.ts).
 * Photos are expiring links made with the photographer's own token.
 *
 * Locally there are no accounts: links and answers are kept in one file in
 * the data folder, and the page is only reachable from this computer.
 */

/** A link takes this many answers in all, so a shared link can't be used to fill storage. */
const MAX_ANSWERS = 60;

const MIGRATION = "20261208000000_review_links.sql";
const TESTIMONIALS_MIGRATION = "20261219000000_testimonials.sql";

/** Kind words asked for before they can be kept (lib/readiness.ts). The page doesn't offer them until then. */
const WORDS_OFF = new AppError(503, "WORDS_SETUP", "Kind words can't be saved just yet. Your approvals are saved.");

/** Shown when sharing is tried before the review links migration has been run. */
const NOT_SET_UP = new AppError(503, "REVIEW_SETUP", "Client review links aren't switched on yet. Please try again later.");

/**
 * Shown when the client's side can't open links: the server's key
 * (CC_DEMO_KEY) is missing or doesn't match the database. The server log
 * says which.
 */
const CANT_OPEN = new AppError(
  503,
  "REVIEW_CANT_OPEN",
  "Your client couldn't open a review link right now, so none was made. Please try again later.",
);

/**
 * CANT_OPEN, with what's wrong and how to fix it added for the founder,
 * the one person who can fix it (CC_FOUNDER_EMAIL). Everyone else gets the
 * plain message.
 */
async function cantOpen(reason: ReviewOffReason): Promise<AppError> {
  const { isFounder } = await import("./founder");
  if (!(await isFounder().catch(() => false))) return CANT_OPEN;
  return new AppError(CANT_OPEN.status, CANT_OPEN.code, `${CANT_OPEN.message} Only you see this: ${REVIEW_OFF_FIX[reason]}`);
}

const hashToken = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

/** The photographer's name as the client sees it ("Shared by …"). */
async function sharedBy(): Promise<string> {
  const name = await getCreator(DEFAULT_CREATOR_ID)
    .then((c) => c.name.trim())
    .catch(() => "");
  return name && name !== "Your studio" ? name : "Your photographer";
}

/** The snapshot a client sees: each written post, with links to its photos from `link`, and the Google review page when set. */
export async function reviewSnapshot(
  project: Project,
  from: string,
  link: (photoId: string) => Promise<string | null>,
  googleReview = "",
): Promise<ReviewSnapshot> {
  const photos = async (ids: (string | null | undefined)[]) => {
    const out: string[] = [];
    for (const id of ids) {
      const url = id ? await link(id) : null;
      if (url) out.push(url);
    }
    return out;
  };
  const posts: ReviewPost[] = [];
  if (project.carousel) {
    const c = project.carousel;
    posts.push({ id: "post", caption: c.postCaption, photos: await photos(c.slides.map((s) => s.photoId)), frame: frameOf(c) });
  }
  if (project.blog) {
    posts.push({ id: "blog", title: project.blog.title, body: project.blog.body, photos: await photos(project.blog.photoIds ?? []) });
  }
  if (project.reel) {
    const r = project.reel;
    const beats = [];
    for (const shot of r.shots) {
      const photo = shot.photoId ? await link(shot.photoId) : null;
      beats.push({ text: shot.text, voiceover: shot.voiceover, seconds: shot.seconds, ...(photo ? { photo } : {}) });
    }
    posts.push({ id: "tiktok", hook: r.hook, caption: r.caption, beats });
  }
  return { v: 1, shoot: project.name, from, posts, ...(googleReview ? { googleReview } : {}) };
}

// ---- Where links are kept ------------------------------------------------

interface LocalLink {
  id: string;
  tokenHash: string;
  projectId: string;
  snapshot: ReviewSnapshot;
  createdAt: string;
  expiresAt: string;
  revokedAt?: string;
  /** Answers to posts, and kind words (post "words", verdict "share" or "private"). */
  answers: (ReviewAnswer | StoredWords)[];
}

/** Kind words as they are kept beside the answers (lib/review.ts reads them back with latestWords). */
interface StoredWords {
  post: "words";
  verdict: "share" | "private";
  comment: string;
  name: string;
  at: string;
}

const LOCAL_FILE = "review-links.json";
let localQueue: Promise<unknown> = Promise.resolve();

/** Reads and rewrites the local links file one change at a time. Links that ended over 30 days ago are dropped. */
function changeLocal<T>(change: (links: LocalLink[]) => T): Promise<T> {
  const run = localQueue.then(async () => {
    const storage = new LocalStorage();
    const stored = (await storage.readJson<{ links?: LocalLink[] }>(LOCAL_FILE))?.links ?? [];
    const cutoff = Date.now() - 30 * 86_400_000;
    const links = stored.filter((l) => Date.parse(l.revokedAt ?? l.expiresAt) > cutoff);
    const result = change(links);
    await storage.writeJson(LOCAL_FILE, { links });
    return result;
  });
  localQueue = run.catch(() => undefined);
  return run;
}

async function readLocal(): Promise<LocalLink[]> {
  await localQueue;
  return (await new LocalStorage().readJson<{ links?: LocalLink[] }>(LOCAL_FILE))?.links ?? [];
}

const isLive = (l: { revokedAt?: string | null; expiresAt: string }) => !l.revokedAt && Date.parse(l.expiresAt) > Date.now();

const LOCAL_PHOTO = /^\/api\/projects\/[A-Za-z0-9-]+\/photos\/[A-Za-z0-9-]+\?size=thumb$/;

/** Which photo links a snapshot may hold: the app's own photo storage. */
function photoOk(url: string): boolean {
  if (!isHosted()) return LOCAL_PHOTO.test(url);
  const origin = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
  return !!origin && url.startsWith(`${origin}/storage/v1/object/sign/photos/`);
}

function hostedOwner(): SupabaseStorage {
  const storage = getStorage();
  if (!(storage instanceof SupabaseStorage)) throw new Error("Hosted review links need the signed-in user's storage.");
  return storage;
}

// ---- The photographer's side --------------------------------------------

/**
 * Makes a review link for a shoot's posts as they are now and returns the
 * client's page address. An earlier link to the same shoot stops working.
 * The caller checks the plan first; hosted, the database checks it again.
 */
export async function makeReviewLink(projectId: string): Promise<{ path: string; expiresAt: string }> {
  if (!(await featureOn("reviewLinks"))) throw NOT_SET_UP;
  const project = await getProject(projectId);
  if (!project.carousel && !project.blog && !project.reel) {
    throw badRequest("Write at least one post before sharing it for review.", "NO_POST");
  }
  const token = randomBytes(32).toString("base64url");
  const from = await sharedBy();
  // Offered to the client after they leave kind words (lib/testimonials.ts).
  const googleReview = (await getSettings()).googleReview;

  if (isHosted()) {
    // The client's page opens links with the server's key. Without it every link would look ended, so none is made.
    if (!publicKey()) {
      console.error("[review] CC_DEMO_KEY is not set, so clients couldn't open a review link (docs/deployment.md).");
      throw await cantOpen("no-key");
    }
    const owner = hostedOwner();
    const seconds = REVIEW_DAYS * 86_400;
    const shared = new Map<string, string>();
    const snapshot = await reviewSnapshot(
      project,
      from,
      async (photoId) => {
        const photo = project.photos.find((p) => p.id === photoId);
        if (!photo) return null;
        if (!shared.has(photoId)) shared.set(photoId, await owner.shareBlob(photoKey(project.id, photo), seconds));
        return shared.get(photoId)!;
      },
      googleReview,
    );
    const { error } = await owner.db.rpc("create_review_link", {
      p_project: project.id,
      p_token_hash: hashToken(token),
      p_snapshot: snapshot,
      p_days: REVIEW_DAYS,
    });
    if (error) {
      if (isMissingFromDatabase(error)) {
        logMissingMigration("create_review_link", MIGRATION);
        throw NOT_SET_UP;
      }
      if (error.message.includes("cc_needs_studio")) throw needsPlan("studio", "Client review links come with Studio.");
      if (error.message.includes("cc_review_link_limit")) {
        throw new AppError(429, "REVIEW_LINK_LIMIT", "That's a lot of review links today. Please try again tomorrow.");
      }
      throw new Error(`create_review_link failed: ${error.code ?? ""} ${error.message.slice(0, 200)}`);
    }
    // Opened once as the client would, so a link that can't open is never handed out.
    let why: ReviewOffReason = "failing";
    const opens = await openReview(token).catch((error: unknown) => {
      if (error instanceof ReviewOff) why = error.reason;
      return null;
    });
    if (!opens) {
      console.error(`[review] a new link didn't open on the client's side (${why}), so it was switched off.`);
      await stopReviewLinks(project.id).catch(() => undefined);
      throw await cantOpen(why);
    }
    return { path: reviewPagePath(token), expiresAt: new Date(Date.now() + seconds * 1000).toISOString() };
  }

  const snapshot = await reviewSnapshot(
    project,
    from,
    async (photoId) => (project.photos.some((p) => p.id === photoId) ? `/api/projects/${project.id}/photos/${photoId}?size=thumb` : null),
    googleReview,
  );
  const now = new Date();
  const expiresAt = new Date(now.getTime() + REVIEW_DAYS * 86_400_000).toISOString();
  await changeLocal((links) => {
    for (const l of links) if (l.projectId === project.id && !l.revokedAt) l.revokedAt = now.toISOString();
    links.push({ id: randomUUID(), tokenHash: hashToken(token), projectId: project.id, snapshot, createdAt: now.toISOString(), expiresAt, answers: [] });
  });
  return { path: reviewPagePath(token), expiresAt };
}

/** The shoot's current link (if it still works) and the answers to its most recent link. */
export async function reviewStatus(projectId: string): Promise<ReviewStatus> {
  await getProject(projectId);
  if (isHosted()) {
    const { db, userId } = hostedOwner();
    const { data: link, error } = await db
      .from("review_links")
      .select("id, created_at, expires_at, revoked_at")
      .eq("user_id", userId)
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      // Before the migration is run there are no links yet: the shoot page still loads.
      if (isMissingFromDatabase(error)) {
        logMissingMigration("review_links", MIGRATION);
        return { link: null, answers: [], words: null };
      }
      throw new Error(`review_links read failed: ${error.code ?? ""} ${error.message.slice(0, 200)}`);
    }
    if (!link) return { link: null, answers: [], words: null };
    const answers = await db
      .from("review_answers")
      .select("post, verdict, comment, name, at")
      .eq("link_id", link.id)
      .order("at", { ascending: false })
      .limit(MAX_ANSWERS);
    if (answers.error) throw new Error(`review_answers read failed: ${answers.error.message.slice(0, 200)}`);
    const live = isLive({ revokedAt: link.revoked_at, expiresAt: link.expires_at });
    return {
      link: live ? { createdAt: link.created_at, expiresAt: link.expires_at } : null,
      answers: latestAnswers(answers.data),
      words: latestWords(answers.data),
    };
  }
  const latest = (await readLocal()).filter((l) => l.projectId === projectId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!latest) return { link: null, answers: [], words: null };
  return {
    link: isLive(latest) ? { createdAt: latest.createdAt, expiresAt: latest.expiresAt } : null,
    answers: latestAnswers(latest.answers),
    words: latestWords(latest.answers),
  };
}

/** Switches off every link to a shoot. Safe to call when there are none. */
export async function stopReviewLinks(projectId: string): Promise<void> {
  if (isHosted()) {
    const { error } = await hostedOwner().db.rpc("revoke_review_links", { p_project: projectId });
    // Before the migration is applied there is nothing to switch off.
    if (error && !isMissingFromDatabase(error)) {
      throw new Error(`revoke_review_links failed: ${error.message.slice(0, 200)}`);
    }
    return;
  }
  if (!(await readLocal()).some((l) => l.projectId === projectId && !l.revokedAt)) return;
  const now = new Date().toISOString();
  await changeLocal((links) => {
    for (const l of links) if (l.projectId === projectId && !l.revokedAt) l.revokedAt = now;
  });
}

// ---- The client's side (signed out) -------------------------------------

const GONE = new AppError(410, "REVIEW_LINK_GONE", "This review link has ended. Ask for a new one.");

/** Why the client's side can't open links, for the server log and the founder. */
export type ReviewOffReason = "no-key" | "key-mismatch" | "not-set-up" | "failing";

/** The client's side is switched off or failing (see CANT_OPEN). Not the same as an ended link. */
export class ReviewOff extends AppError {
  constructor(readonly reason: ReviewOffReason) {
    super(503, "REVIEW_OFF", "Reviews aren't available right now. Please try again later.");
  }
}

/**
 * What to do about each reason, in the founder's terms (docs/deployment.md,
 * "Public site"). Only the founder sees this; clients and other
 * photographers see the plain message.
 */
export const REVIEW_OFF_FIX: Record<ReviewOffReason, string> = {
  "no-key":
    "The server has no CC_DEMO_KEY. Add it in Vercel (Settings, Environment Variables, Production), then redeploy: a new variable only reaches the site after a redeploy.",
  "key-mismatch":
    "The server's CC_DEMO_KEY doesn't match the key saved in the database. Run the public_limits update from docs/deployment.md with exactly the same key as in Vercel (no spaces or line breaks), or set both again.",
  "not-set-up":
    "The database is missing the public site setup. Run supabase/migrations/20261206000000_public_site.sql in the Supabase SQL editor, then save the key's hash as docs/deployment.md says.",
  failing: "The database refused to open the link for another reason. The Vercel log has a line starting with [review] that says what.",
};

async function publicCall(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const key = publicKey();
  if (!key) {
    console.error("[review] CC_DEMO_KEY is not set (docs/deployment.md).");
    throw new ReviewOff("no-key");
  }
  const { plainSupabase } = await import("./auth");
  const { data, error } = await plainSupabase().rpc(fn, { p_key: key, ...args });
  if (!error) return data;
  if (error.message.includes("cc_review_link_gone")) throw GONE;
  if (error.message.includes("cc_review_answer_limit")) {
    throw new AppError(429, "REVIEW_ANSWER_LIMIT", "This link has taken all the answers it can. Ask for a new one.");
  }
  // A check the table refuses: kind words before the testimonials migration has been run.
  if (error.code === "23514") {
    logMissingMigration("review_answers words", TESTIMONIALS_MIGRATION);
    throw new AppError(503, "WORDS_SETUP", "Kind words can't be saved just yet. Your approvals are saved, and you can come back to this link later.");
  }
  console.error(`[review] ${fn} failed: ${error.code ?? ""} ${error.message.slice(0, 200)}`);
  // cc_public_key: CC_DEMO_KEY doesn't match public_limits.key_hash (or no hash was saved).
  if (error.message.includes("cc_public_key")) throw new ReviewOff("key-mismatch");
  if (isMissingFromDatabase(error)) throw new ReviewOff("not-set-up");
  throw new ReviewOff("failing");
}

/** What a client's link opens, or null when it has ended or never existed. */
export async function openReview(token: string): Promise<OpenedReview | null> {
  let raw: { snapshot?: unknown; expiresAt?: unknown; answers?: unknown } | null;
  if (isHosted()) {
    raw = (await publicCall("open_review_link", { p_token: token })) as typeof raw;
  } else {
    const hash = hashToken(token);
    raw = (await readLocal()).find((l) => l.tokenHash === hash && isLive(l)) ?? null;
  }
  if (!raw || typeof raw.expiresAt !== "string") return null;
  const snapshot = parseSnapshot(raw.snapshot, photoOk);
  if (!snapshot) return null;
  return {
    snapshot,
    expiresAt: raw.expiresAt,
    answers: latestAnswers(raw.answers),
    words: latestWords(raw.answers),
    askWords: await featureOn("kindWords"),
  };
}

/** Records a client's answer to one post of a working link, and returns what the page shows next. */
export async function answerReview(
  token: string,
  answer: { post: ReviewPostId; verdict: ReviewVerdict; comment: string; name: string },
): Promise<OpenedReview> {
  const comment = answer.comment.trim().slice(0, MAX_COMMENT);
  const name = answer.name.trim().slice(0, MAX_NAME);
  if (answer.verdict === "changes" && !comment) throw badRequest("Say what you'd like changed.");
  const opened = await openReview(token);
  if (!opened) throw GONE;
  if (!opened.snapshot.posts.some((p) => p.id === answer.post)) throw badRequest("That post isn't part of this review.");

  if (isHosted()) {
    await publicCall("answer_review_link", {
      p_token: token,
      p_post: answer.post,
      p_verdict: answer.verdict,
      p_comment: comment,
      p_name: name,
    });
  } else {
    const hash = hashToken(token);
    await changeLocal((links) => {
      const link = links.find((l) => l.tokenHash === hash && isLive(l));
      if (!link) throw GONE;
      if (link.answers.length >= MAX_ANSWERS) {
        throw new AppError(429, "REVIEW_ANSWER_LIMIT", "This link has taken all the answers it can. Ask for a new one.");
      }
      link.answers.push({ post: answer.post, verdict: answer.verdict, comment, name, at: new Date().toISOString() });
    });
  }
  const after = await openReview(token);
  if (!after) throw GONE;
  return after;
}

/**
 * Records a client's kind words (lib/testimonials.ts), once they have
 * approved every post on a working link. `share` is their yes to being
 * quoted. Newer words replace older ones. Returns what the page shows next.
 */
export async function leaveKindWords(token: string, words: { text: string; name: string; share: boolean }): Promise<OpenedReview> {
  const text = words.text.trim().slice(0, MAX_WORDS);
  const name = words.name.trim().slice(0, MAX_NAME);
  if (!text) throw badRequest("Write a few words first.");
  if (!(await featureOn("kindWords"))) throw WORDS_OFF;
  const opened = await openReview(token);
  if (!opened) throw GONE;
  if (!allApproved(opened)) throw badRequest("Approve each post first.");
  const verdict = words.share ? "share" : "private";
  if (isHosted()) {
    await publicCall("answer_review_link", { p_token: token, p_post: "words", p_verdict: verdict, p_comment: text, p_name: name });
  } else {
    const hash = hashToken(token);
    await changeLocal((links) => {
      const link = links.find((l) => l.tokenHash === hash && isLive(l));
      if (!link) throw GONE;
      if (link.answers.length >= MAX_ANSWERS) {
        throw new AppError(429, "REVIEW_ANSWER_LIMIT", "This link has taken all the answers it can. Ask for a new one.");
      }
      link.answers.push({ post: "words", verdict, comment: text, name, at: new Date().toISOString() });
    });
  }
  const after = await openReview(token);
  if (!after) throw GONE;
  return after;
}
