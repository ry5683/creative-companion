import { describe, expect, it } from "vitest";
import { contrastOf, cssColor, firstFamily, googleFamilies, isPrivateAddress, normalizeAddress, parseSite } from "@/lib/site/read";

describe("website address", () => {
  it("keeps just the host name", () => {
    expect(normalizeAddress("https://www.YourStudio.com/blog/post?x=1")).toBe("yourstudio.com");
    expect(normalizeAddress("  studio.photo  ")).toBe("studio.photo");
    expect(normalizeAddress("ana-weddings.co.uk/")).toBe("ana-weddings.co.uk");
  });

  it("refuses things that aren't public web addresses", () => {
    for (const bad of ["", "localhost", "127.0.0.1", "http://10.0.0.1", "my site.com", "studio", "-bad.com", "a@b.com", "javascript:alert(1)"]) {
      expect(normalizeAddress(bad)).toBeNull();
    }
  });
});

describe("addresses the server must never fetch", () => {
  it("refuses loopback, private, link-local, metadata and reserved addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "::ffff:127.0.0.1", "::ffff:7f00:1", "0:0:0:0:0:ffff:7f00:1", "0:0:0:0:0:ffff:a9fe:a9fe", "fc00::1", "fd12::1", "fe80::1", "ff02::1", "2002:7f00:1::", "not-an-ip"]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
  });

  it("allows public addresses", () => {
    for (const ip of ["8.8.8.8", "172.32.0.1", "151.101.1.69", "2606:4700::6810:84e5", "2a00:1450:4001::200e"]) {
      expect(isPrivateAddress(ip), ip).toBe(false);
    }
  });
});

describe("reading a site's look", () => {
  const html = `<!doctype html><html><head>
    <title>Journal &amp; Work | Ana Ruiz Studio</title>
    <meta name="theme-color" content="#9a5b3c">
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;700&family=Lato:ital,wght@0,400;1,400&display=swap">
    <style>
      body { background-color: #faf8f4; color: rgb(31, 29, 26); font-family: 'Lato', Helvetica, sans-serif; }
      h1, h2 { font-family: "Playfair Display", Georgia, serif; }
      a { color: #9a5b3c }
      header { background: #1f1d1a }
    </style></head>
    <body><header><nav><a href="/">Work</a><a href="/journal/">Journal</a><a href="/about">About</a><a href="/contact">Contact</a></nav></header>
    <main>Hello</main></body></html>`;

  it("finds the name, menu, blog section, colors and fonts", () => {
    const s = parseSite("anaruiz.com", html, "");
    expect(s.name).toBe("Ana Ruiz Studio");
    expect(s.nav).toEqual(["Work", "Journal", "About", "Contact"]);
    expect(s.section).toBe("Journal");
    expect(s.path).toBe("journal");
    expect(s.bg).toBe("#faf8f4");
    expect(s.fg).toBe("#1f1d1a");
    expect(s.acc).toBe("#9a5b3c");
    expect(s.band).toBe("#1f1d1a");
    expect(s.head).toBe("Playfair Display");
    expect(s.body).toBe("Lato");
  });

  it("falls back to readable defaults when the CSS says little", () => {
    const s = parseSite("plain.com", "<html><body><p>Hi</p></body></html>", "");
    expect(s.name).toBe("Plain");
    expect(s.bg).toBe("#ffffff");
    expect(contrastOf(s.fg, s.bg)).toBeGreaterThan(7);
    expect(s.section).toBe("Blog");
    expect(s.path).toBe("blog");
    expect(s.head).toBeNull();
  });

  it("never keeps text that is too faint to read", () => {
    const s = parseSite("faint.com", "<html><head><style>body{background:#fff;color:#eee}</style></head><body></body></html>", "");
    expect(contrastOf(s.fg, s.bg)).toBeGreaterThan(3);
  });

  it("reads Google Fonts links, old and new style", () => {
    expect(googleFamilies('<link rel="stylesheet" href="https://fonts.googleapis.com/css?family=Open+Sans:400,700|Merriweather">')).toEqual(["Open Sans", "Merriweather"]);
    expect(googleFamilies("<style>@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400');</style>")).toEqual(["Inter"]);
  });

  it("takes the first real family from a font stack", () => {
    expect(firstFamily("var(--x), 'Source Serif 4', Georgia, serif")).toBe("Source Serif 4");
    expect(firstFamily("-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif")).toBeNull();
  });

  it("understands common color forms and skips the rest", () => {
    expect(cssColor("#abc")).toBe("#aabbcc");
    expect(cssColor("rgb(1, 2, 3)")).toBe("#010203");
    expect(cssColor("rgba(1,2,3,0.2)")).toBeNull();
    expect(cssColor("var(--bg)")).toBeNull();
    expect(cssColor("white")).toBe("#ffffff");
  });
});

describe("the connected site's header", () => {
  it("keeps the site name readable on a dark header band", async () => {
    const { headerColors } = await import("@/components/site/SitePreview");
    const site = parseSite("anaruiz.com", `<html><head><style>body{background:#faf8f4;color:#1f1d1a} header{background:#1f1d1a} a{color:#9a5b3c}</style></head><body></body></html>`, "");
    expect(site.band).toBe("#1f1d1a");
    const bar = headerColors(site);
    expect(contrastOf(bar.fg, bar.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastOf(bar.acc, bar.bg)).toBeGreaterThanOrEqual(3);
  });

  it("refuses the old IPv6 site-local range", () => {
    expect(isPrivateAddress("fec0::1")).toBe(true);
    expect(isPrivateAddress("feff::1")).toBe(true);
  });
});
