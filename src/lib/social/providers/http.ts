import { PlatformError, type EarlierPost } from "./types";

/**
 * Calls a platform's API and turns its failures into PlatformErrors the
 * person can read. A refused sign-in means "connect again"; being rate
 * limited or the platform being down means "try again later".
 *
 * The platform's own message is logged on the server (it never holds
 * tokens), and only a short, readable version is shown.
 */

const TIMEOUT_MS = 25_000;

/** The readable part of a platform's error reply, whatever its shape. */
export function errorText(body: unknown): string {
  if (!body || typeof body !== "object") return typeof body === "string" ? body.slice(0, 200) : "";
  const b = body as Record<string, unknown>;
  const error = b.error as Record<string, unknown> | string | undefined;
  if (typeof error === "object" && error) {
    const text = error.error_user_msg ?? error.message ?? error.error_description;
    if (typeof text === "string") return text.slice(0, 200);
  }
  if (typeof error === "string") return (typeof b.error_description === "string" ? b.error_description : typeof b.message === "string" ? b.message : error).slice(0, 200);
  const errors = b.errors as { message?: string; detail?: string }[] | undefined;
  if (Array.isArray(errors) && errors[0]) return String(errors[0].message ?? errors[0].detail ?? "").slice(0, 200);
  for (const field of ["message", "detail", "title", "error_message"]) {
    if (typeof b[field] === "string") return (b[field] as string).slice(0, 200);
  }
  return "";
}

/** A count from a platform's answer, or undefined when it isn't there. */
export function count(value: unknown): number | undefined {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** Meta's insights answer ({ data: [{ name, values: [{ value }] }] }) as name -> number. */
export function insightValues(body: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  for (const entry of (body as { data?: { name?: string; values?: { value?: unknown }[]; total_value?: { value?: unknown } }[] } | null)?.data ?? []) {
    const n = count(entry.values?.[0]?.value ?? entry.total_value?.value);
    if (entry.name && n !== undefined) out[entry.name] = n;
  }
  return out;
}

/** Drops the numbers a platform didn't give. */
export function defined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

export async function call(
  platform: string,
  url: string,
  init: RequestInit = {},
): Promise<{ status: number; body: unknown; headers: Headers }> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch {
    throw new PlatformError(`${platform} didn't answer. It will be tried again.`, { retry: true });
  }
  const raw = await response.text();
  let body: unknown = raw;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    // Not JSON: keep the text.
  }
  if (response.ok) return { status: response.status, body, headers: response.headers };

  const said = errorText(body);
  console.error(`[social] ${platform} ${init.method ?? "GET"} ${new URL(url).pathname} -> ${response.status} ${said}`);
  if (response.status === 401) {
    throw new PlatformError(`${platform} stopped accepting the connection. Connect it again in Settings.`, { reconnect: true });
  }
  if (response.status === 429) throw new PlatformError(`${platform} asked to slow down. It will be tried again.`, { retry: true });
  if (response.status >= 500) throw new PlatformError(`${platform} had a problem on its side. It will be tried again.`, { retry: true });
  if (response.status === 403) {
    throw new PlatformError(said ? `${platform} refused: ${said}` : `${platform} refused. The account may not allow this.`);
  }
  throw new PlatformError(said ? `${platform} said: ${said}` : `${platform} refused the post.`);
}

/** A JSON body for a POST. */
export const json = (value: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(value),
});

/** A form body for a POST. */
export const form = (value: Record<string, string>, headers: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded", ...headers },
  body: new URLSearchParams(value).toString(),
});

export const bearer = (token: string): Record<string, string> => ({ Authorization: `Bearer ${token}` });

/** Downloads one photo for platforms that want the bytes rather than a link. Never follows it elsewhere: sendOne checked this address (isPhotoLink), not the next. */
export async function photoBytes(platform: string, url: string): Promise<{ bytes: Uint8Array; type: string }> {
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store", redirect: "error" });
  } catch {
    throw new PlatformError(`A photo couldn't be fetched for ${platform}. It will be tried again.`, { retry: true });
  }
  if (!response.ok) {
    throw new PlatformError(
      response.status === 400 || response.status === 403 || response.status === 404
        ? "A photo for this post is no longer available. Schedule it again from the shoot."
        : `A photo couldn't be fetched for ${platform}. It will be tried again.`,
      { retry: response.status >= 500 },
    );
  }
  return { bytes: new Uint8Array(await response.arrayBuffer()), type: response.headers.get("content-type") || "image/jpeg" };
}

/** Seconds from now as an ISO time, or null. */
export function expiresIn(seconds: unknown, now = Date.now()): string | null {
  const n = Number(seconds);
  return Number.isFinite(n) && n > 0 ? new Date(now + n * 1000).toISOString() : null;
}

/** True when tokens expire within `days`. */
export function expiresWithin(expiresAt: string | null | undefined, days: number, now = Date.now()): boolean {
  if (!expiresAt) return false;
  return Date.parse(expiresAt) - now < days * 86_400_000;
}

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The app id and secret for a platform, from the environment, or null when not set up. */
export function credentials(idName: string, secretName: string): { id: string; secret: string } | null {
  const id = process.env[idName]?.trim();
  const secret = process.env[secretName]?.trim();
  return id && secret ? { id, secret } : null;
}

export function need<T>(value: T | null, platform: string): T {
  if (value === null) throw new PlatformError(`${platform} isn't set up on this app yet.`);
  return value;
}

/** Reads a string field from an API reply, or throws a readable error. */
export function field(body: unknown, name: string, platform: string): string {
  const value = (body as Record<string, unknown> | null)?.[name];
  if (typeof value === "string" && value) return value;
  if (typeof value === "number") return String(value);
  throw new PlatformError(`${platform} sent back something unexpected. It will be tried again.`, { retry: true });
}

/** A platform's time as ISO, or null. Meta writes "+0000" without a colon, which not every reader takes. */
export function isoTime(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const t = Date.parse(String(value).replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** True when `at` is after `since`. */
export const after = (at: string | null, since: string): at is string => !!at && at > since;

/**
 * One earlier post from a platform's answer, or null when it has no words
 * or no date (a photo-only post teaches nothing about how someone writes).
 */
export function earlierPost(id: unknown, text: unknown, url: unknown, at: unknown, likes?: unknown, comments?: unknown): EarlierPost | null {
  const words = typeof text === "string" ? text.trim() : "";
  const when = isoTime(at);
  if (!words || !when || (typeof id !== "string" && typeof id !== "number")) return null;
  const liked = count(likes);
  const said = count(comments);
  return {
    id: String(id),
    text: words,
    url: typeof url === "string" && /^https:\/\//.test(url) ? url : null,
    at: when,
    ...(liked !== undefined || said !== undefined ? { reactions: (liked ?? 0) + (said ?? 0) } : {}),
  };
}
