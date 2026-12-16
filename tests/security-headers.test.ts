import { describe, expect, it } from "vitest";
import { KIT_HEADERS, contentSecurityPolicy, securityHeaders, supabaseOrigin } from "@/lib/securityHeaders";

const value = (headers: { key: string; value: string }[], key: string) => headers.find((h) => h.key === key)?.value;

describe("security headers", () => {
  const supabase = "https://abc.supabase.co";

  it("lets pages load and contact only this site and the Supabase project", () => {
    const csp = contentSecurityPolicy(supabase);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain(`connect-src 'self' ${supabase}`);
    expect(csp).toContain(`img-src 'self' data: blob: ${supabase}`);
    // Hosted videos redirect to signed Supabase links; without this every <video> is blocked.
    expect(csp).toContain(`media-src 'self' blob: ${supabase}`);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).not.toContain("unsafe-eval");
  });

  it("allows Google Fonts stylesheets and font files, and nothing else from Google", () => {
    const csp = contentSecurityPolicy(null);
    expect(csp).toContain("style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;");
    expect(csp).toContain("font-src 'self' https://fonts.gstatic.com;");
    expect(csp).toContain("connect-src 'self';");
    expect(csp).toContain("script-src 'self' 'unsafe-inline';");
  });

  it("keeps the app out of other sites' frames and stops type guessing", () => {
    const headers = securityHeaders(true, supabase);
    expect(value(headers, "X-Frame-Options")).toBe("DENY");
    expect(value(headers, "X-Content-Type-Options")).toBe("nosniff");
    expect(value(headers, "Permissions-Policy")).toContain("microphone=(self)");
    expect(value(headers, "Permissions-Policy")).toContain("camera=()");
  });

  it("asks for HTTPS only on the hosted site, never on the local http://localhost version", () => {
    expect(value(securityHeaders(true, supabase), "Strict-Transport-Security")).toMatch(/max-age=\d+/);
    expect(value(securityHeaders(false, null), "Strict-Transport-Security")).toBeUndefined();
  });

  it("lets only this site frame the tour, and nothing frames the app", () => {
    expect(value(securityHeaders(true, supabase), "X-Frame-Options")).toBe("DENY");
    expect(value(securityHeaders(true, supabase), "Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(value(securityHeaders(true, supabase, true), "X-Frame-Options")).toBe("SAMEORIGIN");
    expect(value(securityHeaders(true, supabase, true), "Content-Security-Policy")).toContain("frame-ancestors 'self'");
  });

  it("allows run-time code only where asked (the click-through prototype)", () => {
    expect(value(securityHeaders(true, supabase), "Content-Security-Policy")).not.toContain("unsafe-eval");
    expect(value(securityHeaders(true, supabase, false, true), "Content-Security-Policy")).toContain("'unsafe-eval'");
    expect(value(securityHeaders(true, supabase, false, true), "X-Frame-Options")).toBe("DENY");
  });

  it("never passes the post kit's private link on to other sites", () => {
    expect(value(KIT_HEADERS, "Referrer-Policy")).toBe("no-referrer");
  });

  it("reads only the origin of the Supabase address", () => {
    expect(supabaseOrigin("https://abc.supabase.co/some/path")).toBe(supabase);
    expect(supabaseOrigin("not a url")).toBeNull();
    expect(supabaseOrigin(undefined)).toBeNull();
  });
});
