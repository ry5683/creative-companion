import type { Platform } from "../accounts";
import type { Incoming } from "../inbox";
import type { PostResults } from "../results";

/**
 * What every platform's code (one file each in this folder) offers the rest
 * of the app. The rest of the app never calls a platform's API directly.
 */

/** A sign-in to a platform, as it gave it. Kept sealed (../seal.ts). */
export interface Tokens {
  access: string;
  refresh?: string | null;
  /** When `access` stops working, if the platform says. */
  expiresAt?: string | null;
}

/** The account that was connected. */
export interface ConnectedAccount {
  /** The platform's id for it. */
  id: string;
  /** Its display name. */
  name: string;
  /** "@handle", where the platform has one. */
  handle: string | null;
  /** Anything else a platform needs to post (a Facebook Page's id, a Bluesky server). */
  extra?: Record<string, string>;
}

export interface Connection {
  account: ConnectedAccount;
  tokens: Tokens;
}

/** A post ready to go: the words, and photos as links the platform (or this server) can download. */
export interface OutgoingPost {
  text: string;
  photos: { url: string; alt?: string }[];
  /** Instagram usernames invited as collaborators (at most three). Other platforms ignore it. */
  collaborators?: string[];
  /** Pinterest: the pin's title. */
  title?: string;
  /** Pinterest: where a tap on the pin goes. Google: where its button goes. */
  link?: string;
  /** Google Business Profile: the update's button (lib/platforms.ts GOOGLE_BUTTONS). */
  button?: string;
}

export interface Published {
  /** The platform's id for the post. */
  id: string;
  /** Where to see it. */
  url: string | null;
}

/**
 * One of the person's own earlier posts, read once when they connect so
 * drafts sound like them from the first shoot (lib/pastWork.ts).
 */
export interface EarlierPost {
  /** The platform's id for it. */
  id: string;
  text: string;
  url: string | null;
  /** When it went out (ISO). */
  at: string;
  /** Likes plus comments, where the platform says, to prefer the posts people liked most. */
  reactions?: number;
}

export interface SocialProvider {
  readonly platform: Platform;
  /** True when the founder has set this platform up (its app id and secret are in the environment). */
  configured(): boolean;
  /** The platform's sign-in page. `challenge` is the PKCE code challenge, for platforms that use one. */
  authorizeUrl?(p: { state: string; redirectUri: string; challenge: string }): string;
  /** Turns the code the sign-in page sent back into a connection. */
  finishConnect?(p: { code: string; redirectUri: string; verifier: string }): Promise<Connection>;
  /** Bluesky: connects with a handle and an app password, which is never stored. */
  connectWithPassword?(handle: string, password: string): Promise<Connection>;
  /** New tokens when these are close to expiring, or null when they're fine as they are. */
  refresh(connection: Connection): Promise<Tokens | null>;
  publish(connection: Connection, post: OutgoingPost): Promise<Published>;
  /** Comments and messages to the account since `since` (ISO), for replies. Missing where the platform doesn't allow it. */
  fetchIncoming?(connection: Connection, since: string): Promise<Incoming[]>;
  /** Answers one comment or message. */
  sendReply?(connection: Connection, item: Incoming, text: string): Promise<Published>;
  /** How a published post did, by the id `publish` returned. Missing where the platform doesn't share it. */
  fetchResults?(connection: Connection, externalId: string): Promise<PostResults>;
  /** The account's own latest posts, newest first, for learning how they write. Missing where the platform doesn't allow it. */
  fetchEarlierPosts?(connection: Connection, limit: number): Promise<EarlierPost[]>;
}

/**
 * A platform said no. `message` is written for the person ("Instagram
 * needs a photo"), `retry` says whether trying again later might work, and
 * `reconnect` that the sign-in stopped working and they must connect again.
 */
export class PlatformError extends Error {
  readonly retry: boolean;
  readonly reconnect: boolean;
  constructor(message: string, options: { retry?: boolean; reconnect?: boolean } = {}) {
    super(message);
    this.name = "PlatformError";
    this.retry = options.retry ?? false;
    this.reconnect = options.reconnect ?? false;
  }
}
