/**
 * Pages that work without an account and show none of the app around them
 * (no voice bar, no settings sync, no welcome): signing in, the phone post
 * kit, and a client's review link.
 */
export const PUBLIC_PAGES = ["/sign-in", "/kit", "/approve"];

export function isPublicPage(path: string | null | undefined): boolean {
  return !!path && PUBLIC_PAGES.some((page) => path === page || path.startsWith(`${page}/`) || path.startsWith(`${page}?`));
}

/** Where signed-out visitors to "/" are sent (src/proxy.ts). */
export const SIGN_IN_PATH = "/sign-in";

/** Supabase keeps the session in cookies named sb-<project>-auth-token (split into .0, .1 when long). */
export function hasSessionCookie(names: string[]): boolean {
  return names.some((name) => /^sb-[a-z0-9]+-auth-token(?:\.\d+)?$/i.test(name));
}
