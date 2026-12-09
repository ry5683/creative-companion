/**
 * Pages that work without an account and show none of the app around them
 * (no top bar, no voice bar, no settings sync, no welcome): signing in, the
 * phone post kit, a client's review link, the public landing page, and the
 * page Stripe ends on inside the iPhone app.
 */
export const PUBLIC_PAGES = ["/sign-in", "/kit", "/approve", "/welcome", "/back-to-app"];

export function isPublicPage(path: string | null | undefined): boolean {
  return !!path && PUBLIC_PAGES.some((page) => path === page || path.startsWith(`${page}/`) || path.startsWith(`${page}?`));
}

/** The public landing page: hosted, signed-out visitors to "/" are sent here (src/proxy.ts). */
export const LANDING_PATH = "/welcome";

export function isLandingPage(path: string | null | undefined): boolean {
  return path === LANDING_PATH || !!path?.startsWith(`${LANDING_PATH}/`);
}

/** Supabase keeps the session in cookies named sb-<project>-auth-token (split into .0, .1 when long). */
export function hasSessionCookie(names: string[]): boolean {
  return names.some((name) => /^sb-[a-z0-9]+-auth-token(?:\.\d+)?$/i.test(name));
}
