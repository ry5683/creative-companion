/**
 * Security headers for every page and API reply, set in next.config.ts.
 *
 * The content security policy limits what a page may load or contact: only
 * this site, plus the Supabase project (the phone post kit loads its photos
 * and caption from there), plus Google Fonts stylesheets and font files
 * (the blog preview uses the fonts of the photographer's own site). So even if some text were ever shown unescaped,
 * it could not load a script from elsewhere or send data to another site.
 * Inline scripts stay allowed: Next.js and the theme script need them, and
 * a per-request nonce would turn every page dynamic.
 *
 * Development is left without a policy: hot reload needs eval and websockets.
 */
type Header = { key: string; value: string };

export function supabaseOrigin(url = process.env.NEXT_PUBLIC_SUPABASE_URL): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export function contentSecurityPolicy(supabase: string | null): string {
  const extra = supabase ? ` ${supabase}` : "";
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    // Google Fonts: the blog preview shows a post in the fonts the photographer's own site uses.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    `img-src 'self' data: blob:${extra}`,
    `connect-src 'self'${extra}`,
    "font-src 'self' https://fonts.gstatic.com",
    // Videos (originals and playable copies) redirect to short-lived Supabase links.
    `media-src 'self' blob:${extra}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** hosted: also tell browsers to use HTTPS only. Locally the app is plain http://localhost. */
export function securityHeaders(hosted: boolean, supabase = supabaseOrigin()): Header[] {
  const headers = [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(supabase) },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self), payment=(), usb=()" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];
  if (hosted) headers.push({ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" });
  return headers;
}

/** Post kit and client review links carry their key in the address: never pass it on to another site. */
export const KIT_HEADERS: Header[] = [{ key: "Referrer-Policy", value: "no-referrer" }];
