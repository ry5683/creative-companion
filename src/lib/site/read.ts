/**
 * Reading the look of a person's website from its HTML and CSS: name, menu,
 * blog section, colors and fonts. Pure functions, so they run (and are
 * tested) anywhere; the fetching lives in fetchSite.ts on the server.
 */

export interface SiteInfo {
  /** "yourstudio.com" */
  host: string;
  name: string;
  /** Menu labels, at most six. */
  nav: string[];
  /** The blog's section label and path ("Journal", "journal"). */
  section: string;
  path: string;
  bg: string;
  fg: string;
  mut: string;
  acc: string;
  /** A header band color when the header has its own background. */
  band: string | null;
  /** Font families as the site names them (first choice of each stack). */
  head: string | null;
  body: string | null;
  /** Generic fallback when no font could be read. */
  serif: boolean;
}

/** "https://www.YourStudio.com/blog/" -> "yourstudio.com"; null when it isn't a web address. */
export function normalizeAddress(input: string): string | null {
  const v = input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "");
  if (v.length > 253) return null;
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/.test(v)) return null;
  return v;
}

/** True for addresses a server must never be sent to: loopback, private, link-local, carrier NAT, multicast and reserved ranges. */
export function isPrivateAddress(ip: string): boolean {
  const v4 = ip.match(/^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/i);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (!ip.includes(":") || !URL.canParse(`http://[${ip}]`)) return true;
  // One address has many spellings (0:0:0:0:0:ffff:7f00:1 is ::ffff:7f00:1); URL writes the short one.
  const s = new URL(`http://[${ip}]`).hostname.slice(1, -1);
  if (s === "::" || s === "::1") return true;
  // IPv4-mapped in hex form (::ffff:7f00:1) and other embedded IPv4 forms are refused outright.
  if (s.startsWith("::ffff:") || s.startsWith("64:ff9b:") || s.startsWith("::")) return true;
  const first = parseInt(s.split(":")[0] || "0", 16);
  return (
    (first & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (first & 0xffc0) === 0xfe80 || // fe80::/10 link-local
    (first & 0xffc0) === 0xfec0 || // fec0::/10 site-local (deprecated, still routed on some networks)
    (first & 0xff00) === 0xff00 || // multicast
    (first === 0x2001 && parseInt(s.split(":")[1] || "0", 16) < 0x200) || // 2001::/23 special-purpose (Teredo, docs)
    first === 0x2002 // 6to4, which can wrap a private IPv4
  );
}

/* ----------------------------------------------------------------- HTML */

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n) % 0x110000));

const text = (html: string) => decode(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? decode(m[2] ?? m[3] ?? m[4] ?? "") : null;
}

/** A page's <meta> value by property or name ("og:title", "theme-color"), decoded. */
export function meta(html: string, key: string): string | null {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const t = m[0];
    if ((attr(t, "property") ?? attr(t, "name"))?.toLowerCase() === key) return attr(t, "content");
  }
  return null;
}

/** Stylesheet links on the page, as written. */
export function stylesheetLinks(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = attr(m[0], "rel")?.toLowerCase() ?? "";
    const href = attr(m[0], "href");
    if (href && rel.split(/\s+/).includes("stylesheet")) out.push(href);
  }
  return out;
}

/** Families named in Google Fonts links, in order. */
export function googleFamilies(html: string): string[] {
  const out: string[] = [];
  for (const href of [...stylesheetLinks(html), ...[...html.matchAll(/@import\s+url\(\s*["']?([^"')]+)/gi)].map((m) => m[1])]) {
    if (!/fonts\.googleapis\.com\/css/i.test(href)) continue;
    let q: URLSearchParams;
    try {
      q = new URL(href, "https://fonts.googleapis.com").searchParams;
    } catch {
      continue;
    }
    for (const fam of q.getAll("family"))
      for (const one of fam.split("|")) {
        const name = one.split(":")[0].replace(/\+/g, " ").trim();
        if (name && !out.includes(name)) out.push(name);
      }
  }
  return out;
}

const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|-apple-system|blinkmacsystemfont|inherit|initial|unset|revert|emoji|math|fangsong|segoe ui|helvetica|helvetica neue|arial|times|times new roman|georgia)$/i;

/** The first real family in a font-family list ("'Lora', Georgia, serif" -> "Lora"). */
export function firstFamily(list: string): string | null {
  for (const part of list.split(",")) {
    const f = part.trim().replace(/^["']|["']$/g, "").trim();
    if (!f || f.startsWith("var(") || GENERIC.test(f)) continue;
    if (/^[\w][\w .-]{0,60}$/.test(f)) return f;
  }
  return null;
}

const SERIF_HINT = /serif/i;

interface Rule {
  sel: string;
  body: string;
}

function rules(css: string): Rule[] {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: Rule[] = [];
  for (const m of clean.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) out.push({ sel: m[1].trim().toLowerCase(), body: m[2] });
  return out;
}

function decl(body: string, prop: string): string | null {
  const m = body.match(new RegExp(`(?:^|;|\\s)${prop}\\s*:\\s*([^;]+)`, "i"));
  return m ? m[1].replace(/!important/i, "").trim() : null;
}

/** A CSS color as #rrggbb, for hex, rgb() and a few names; null for anything else (variables, gradients). */
export function cssColor(v: string | null): string | null {
  if (!v) return null;
  const s = v.trim().toLowerCase();
  if (s === "white" || s === "#fff" || s === "#ffffff") return "#ffffff";
  if (s === "black" || s === "#000" || s === "#000000") return "#000000";
  let m = s.match(/^#([0-9a-f]{3})$/);
  if (m) return "#" + [...m[1]].map((c) => c + c).join("");
  m = s.match(/^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/);
  if (m) return "#" + m[1];
  m = s.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
  if (m) {
    if (m[4] !== undefined && parseFloat(m[4]) < (m[4].endsWith("%") ? 90 : 0.9)) return null;
    return "#" + [m[1], m[2], m[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("");
  }
  return null;
}

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function luminance(h: string) {
  const [r, g, b] = rgb(h).map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrastOf(a: string, b: string): number {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const mix = (a: string, b: string, t: number) => "#" + rgb(a).map((v, i) => Math.round(v * (1 - t) + rgb(b)[i] * t).toString(16).padStart(2, "0")).join("");

const selects = (sel: string, re: RegExp) => sel.split(",").some((s) => re.test(s.trim()));

const BLOG = /^\/?(blog|journal|news|stories|articles|posts|diary|notes|writing)(\/|$)/i;

/** Reads a site's look from its home page HTML and the CSS it uses (inline plus fetched sheets). */
export function parseSite(host: string, html: string, css: string): SiteInfo {
  const titleText = text(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const fallback = host.split(".")[0].replace(/^./, (c) => c.toUpperCase());
  const fromTitle = titleText.split(/\s[|–—·-]\s/).map((s) => s.trim()).filter(Boolean);
  const name = (meta(html, "og:site_name") ?? (fromTitle.length > 1 ? fromTitle[fromTitle.length - 1] : fromTitle[0]) ?? fallback).slice(0, 40) || fallback;

  // Menu: links in the first <nav>, else the <header>.
  const navHtml = html.match(/<nav\b[\s\S]*?<\/nav>/i)?.[0] ?? html.match(/<header\b[\s\S]*?<\/header>/i)?.[0] ?? "";
  const nav: string[] = [];
  let section = "Blog", path = "blog";
  let foundBlog = false;
  for (const m of navHtml.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const label = text(m[2]);
    const href = attr(`<a ${m[1]}>`, "href") ?? "";
    if (!label || label.length > 22 || nav.includes(label)) continue;
    if (nav.length < 6) nav.push(label);
    if (!foundBlog) {
      let p = href;
      try {
        p = new URL(href, `https://${host}`).pathname;
      } catch {
        // keep as written
      }
      const b = p.match(BLOG);
      if (b) {
        foundBlog = true;
        section = label;
        path = b[1].toLowerCase();
      }
    }
  }
  if (!foundBlog) {
    const b = [...html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["']/gi)].map((m) => {
      try {
        return new URL(m[1], `https://${host}`).pathname.match(BLOG);
      } catch {
        return null;
      }
    }).find(Boolean);
    if (b) {
      path = b[1].toLowerCase();
      section = path.replace(/^./, (c) => c.toUpperCase());
    }
  }

  const all = rules(css + "\n" + [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n"));
  const inlineBody = attr(html.match(/<body\b[^>]*>/i)?.[0] ?? "", "style") ?? "";
  const find = (re: RegExp, prop: string): string | null => {
    let found: string | null = null;
    for (const r of all) if (selects(r.sel, re)) found = decl(r.body, prop) ?? found;
    return found;
  };
  const rootish = /^(html|body|:root)$/;
  let bg = cssColor(decl(inlineBody, "background-color") ?? decl(inlineBody, "background")) ?? cssColor(find(rootish, "background-color")) ?? cssColor(find(rootish, "background")) ?? "#ffffff";
  let fg = cssColor(decl(inlineBody, "color")) ?? cssColor(find(rootish, "color")) ?? null;
  if (!fg || contrastOf(fg, bg) < 3) fg = luminance(bg) > 0.4 ? "#1b1b1b" : "#f2f2f2";
  if (contrastOf(fg, bg) < 3) bg = luminance(fg) > 0.4 ? "#141414" : "#ffffff";
  const linkC = cssColor(find(/^a$/, "color"));
  const theme = cssColor(meta(html, "theme-color"));
  const acc = [linkC, theme].find((c) => c && contrastOf(c, bg) >= 2.2) ?? fg;
  const bandC = cssColor(find(/^(header|\.site-header|#header|\.header)$/, "background-color")) ?? cssColor(find(/^(header|\.site-header|#header|\.header)$/, "background"));
  const band = bandC && bandC !== bg && contrastOf(bandC, bg) > 1.3 ? bandC : null;

  const bodyList = find(rootish, "font-family");
  const headList = find(/^(h1|h2|h1\.[\w-]+|\.entry-title|\.post-title)$/, "font-family");
  const google = googleFamilies(html + "\n" + css);
  const body = (bodyList && firstFamily(bodyList)) ?? google[google.length > 1 ? 1 : 0] ?? null;
  const head = (headList && firstFamily(headList)) ?? (google.length > 1 ? google[0] : body);
  const serif = SERIF_HINT.test(headList ?? bodyList ?? "") && !/sans-serif/i.test(headList ?? bodyList ?? "");

  return { host, name, nav, section, path, bg, fg, mut: mix(fg, bg, 0.45), acc: acc ?? fg, band, head, body, serif };
}
