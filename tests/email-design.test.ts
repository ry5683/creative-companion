import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AUTH_TEMPLATES, EMAIL_ASSETS, escapeHtml, plainTextEmail, renderEmail } from "@/lib/email-design";

/**
 * Every email in the app's look: the Supabase sign-in templates committed in
 * docs/email-templates/ and the HTML the app sends through Resend.
 */

const root = path.resolve(import.meta.dirname, "..");

describe("the sign-in email templates", () => {
  it("are committed exactly as built (run npm run emails:build after a change)", async () => {
    for (const t of AUTH_TEMPLATES) {
      expect(await readFile(path.join(root, "docs/email-templates", t.file), "utf8"), t.file).toBe(t.html);
    }
  });

  it("cover every Supabase sign-in email, once each", () => {
    expect(AUTH_TEMPLATES.map((t) => t.apiKey).sort()).toEqual(
      ["confirmation", "email_change", "invite", "magic_link", "reauthentication", "recovery"].sort(),
    );
  });

  it("link only to types /auth/confirm accepts, in the any-browser token_hash style", async () => {
    const route = await readFile(path.join(root, "src/app/auth/confirm/route.ts"), "utf8");
    const accepted = [...route.matchAll(/"(\w+)"/g)].map((m) => m[1]);
    for (const t of AUTH_TEMPLATES) {
      for (const [, href] of t.html.matchAll(/href="([^"]*auth\/confirm[^"]*)"/g)) {
        expect(href, t.file).toMatch(/^\{\{ \.SiteURL \}\}\/auth\/confirm\?token_hash=\{\{ \.TokenHash \}\}&type=\w+$/);
        expect(accepted, t.file).toContain(href.split("type=")[1]);
      }
    }
  });

  it("keep the code for the Lightroom plugin and the reauthentication email", () => {
    for (const file of ["magic-link.html", "reauthentication.html"]) {
      expect(AUTH_TEMPLATES.find((t) => t.file === file)?.html).toContain("{{ .Token }}");
    }
  });

  it("use only template variables Supabase knows", () => {
    const known = new Set(["SiteURL", "TokenHash", "Token", "Email", "NewEmail"]);
    for (const t of AUTH_TEMPLATES) {
      for (const [, name] of t.html.matchAll(/\{\{\s*\.(\w+)\s*\}\}/g)) expect(known, `${t.file}: ${name}`).toContain(name);
      // Anything else that opens a template action would break the template in Supabase.
      expect(t.html.match(/\{\{/g)?.length, t.file).toBe(t.html.match(/\{\{\s*\.\w+\s*\}\}/g)?.length);
    }
  });

  it("load the mark and fonts from the site, and those files are in public/", async () => {
    for (const asset of Object.values(EMAIL_ASSETS)) {
      await expect(readFile(path.join(root, "public", asset))).resolves.toBeTruthy();
      expect(AUTH_TEMPLATES[0].html).toContain(`{{ .SiteURL }}${asset}`);
    }
  });

  it("stay well under Gmail's clipping size and inline every style that matters", () => {
    for (const t of AUTH_TEMPLATES) {
      expect(t.html.length, t.file).toBeLessThan(20_000);
      // Outlook for Windows shows the button's color only from the cell.
      if (t.html.includes(`class="cc-btn"`)) expect(t.html, t.file).toContain('bgcolor="#12827a"');
      expect(t.html, t.file).not.toMatch(/<svg|<script/i);
      // Supabase's Go html/template removes comments, so nothing may rely on one.
      expect(t.html, t.file).not.toContain("<!--");
    }
  });
});

describe("the app's own emails", () => {
  it("escape what a person typed", () => {
    const html = plainTextEmail({ subject: "Feedback from <a@b.c>", text: 'Hi <img src=x onerror="alert(1)">\n\nSecond & last' });
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("Hi &lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).toContain("Feedback from &lt;a@b.c&gt;");
    expect(html).toContain("Second &amp; last");
  });

  it("never cut an escaped character in the inbox preview", () => {
    const html = plainTextEmail({ subject: "x", text: `${"a".repeat(116)}&&&&&&&&&&` });
    expect(html).toContain(`${"a".repeat(116)}&amp;…`);
  });

  it("show the mark only when the site's address is known", () => {
    expect(plainTextEmail({ subject: "x", text: "y" })).not.toContain("<img");
    expect(plainTextEmail({ subject: "x", text: "y", site: "https://example.com/" })).toContain('src="https://example.com/email/mark.png"');
  });

  it("escapeHtml covers the five characters", () => {
    expect(escapeHtml(`<&>"'`)).toBe("&lt;&amp;&gt;&quot;&#39;");
  });

  it("render a dark version for mail apps that ask for one", () => {
    const html = renderEmail({ title: "t", preheader: "p", heading: "h", blocks: [], footnote: "f" });
    expect(html).toContain("@media (prefers-color-scheme:dark)");
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
  });
});
