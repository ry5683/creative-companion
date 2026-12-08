import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { hasSessionCookie, isPublicPage } from "@/lib/publicPages";
import { proxy } from "@/proxy";

/** Where signed-out visitors go (src/proxy.ts) and which pages show none of the app around them. */
describe("signed-out visitors", () => {
  const visit = (cookie?: string) =>
    proxy(new NextRequest("https://creative-companion.app/", { headers: cookie ? { cookie } : {} }));

  it("sends signed-out visitors of the hosted site to sign-in, and lets everyone else through", () => {
    process.env.CC_STORAGE = "supabase";
    expect(visit().headers.get("location")).toBe("https://creative-companion.app/sign-in");
    expect(visit("sb-abcdef-auth-token=x").headers.get("location")).toBeNull();
    expect(visit("sb-abcdef-auth-token.0=x; sb-abcdef-auth-token.1=y").headers.get("location")).toBeNull();
    delete process.env.CC_STORAGE;
    expect(visit().headers.get("location")).toBeNull();
  });

  it("knows the session cookie and the pages without the app around them", () => {
    expect(hasSessionCookie(["theme", "sb-xyz-auth-token"])).toBe(true);
    expect(hasSessionCookie(["sb-xyz-other"])).toBe(false);
    expect(isPublicPage("/sign-in")).toBe(true);
    expect(isPublicPage("/kit")).toBe(true);
    // The landing page was removed; nothing at /welcome is public any more.
    expect(isPublicPage("/welcome")).toBe(false);
    // A client's review link is public; the photographer's Approved page is not.
    expect(isPublicPage("/approve")).toBe(true);
    expect(isPublicPage("/approved")).toBe(false);
    expect(isPublicPage("/")).toBe(false);
  });
});
