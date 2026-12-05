"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { connectWebsite, readBlogCapture, useReading } from "@/lib/site/actions";
import { CAPTURE_ACCEPT } from "@/lib/site/capture";
import { findFont, fontNames, loadGoogleFont, previewFontName, type FontPick } from "@/lib/site/fonts";
import { contrastOf, normalizeAddress, type SiteInfo } from "@/lib/site/read";
import { useProfile } from "@/lib/companion/store";
import { saveSite, siteView, useCapture, useSite, type LoadedCapture, type SiteFonts, type SiteView } from "@/lib/site/store";
import { BlogFlow, BlogPreview, type BlogLook } from "../DraftPreviews";

type Photo = { src: string; alt: string };

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex max-w-full flex-wrap gap-1 rounded-[12px] bg-stone-100 p-1">
      {options.map(([k, text]) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === k}
          onClick={() => onChange(k)}
          className={`min-h-9 max-w-[16rem] truncate rounded-[9px] px-3 text-[13px] font-medium transition sm:min-h-8 ${
            value === k ? "bg-surface text-stone-900 shadow-[var(--shadow-float)]" : "text-stone-600 hover:text-stone-900"
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

const link = "text-violet-700 underline underline-offset-2 hover:text-violet-900";

export function slugOf(title: string): string {
  return (
    title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .replace(/-+$/, "") || "new-post"
  );
}

const today = () => new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

/** A browser window around a page: three dots and the address the post would have. */
function Browser({ url, bg, children }: { url: string; bg: string; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl border border-stone-200 shadow-[var(--shadow-float)]" style={{ background: bg }}>
      <div className="flex items-center gap-1.5 border-b border-stone-200 bg-stone-100 px-3 py-2">
        <i className="h-2.5 w-2.5 rounded-full bg-stone-300" />
        <i className="h-2.5 w-2.5 rounded-full bg-stone-300" />
        <i className="h-2.5 w-2.5 rounded-full bg-stone-300" />
        <span className="ml-2 min-w-0 flex-1 truncate rounded-md bg-surface px-2.5 py-1 font-mono text-[11.5px] text-stone-600">{url}</span>
      </div>
      {children}
    </div>
  );
}

/**
 * The blog post as it will look on the photographer's own site: their
 * connected site, a page rebuilt from a capture of their blog, or a simple
 * page when neither is set up.
 */
export function SitePreview({ title, body, photos, author: creator }: { title: string; body: string; photos: Photo[]; author: string }) {
  const state = useSite();
  // The byline is the person's own name from Settings, else the shoot's creator.
  const author = useProfile().name.trim() || creator;
  const view = siteView(state);
  const host = state.site?.host ?? "yoursite.com";
  const url = `${host}/${state.site?.path ?? "blog"}/${slugOf(title)}`;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[11.5px] uppercase tracking-wide text-stone-600">How it looks on your site</span>
        <Seg<SiteView>
          label="Which page"
          value={view}
          onChange={(v) => saveSite({ view: v })}
          options={[
            ["site", state.site ? state.site.host : "Your site"],
            ["shot", "From a capture"],
            ["plain", "Simple page"],
          ]}
        />
      </div>
      {view === "site" ? (
        state.site ? <ConnectedPage title={title} body={body} photos={photos} author={author} url={url} /> : <ConnectCard />
      ) : view === "shot" ? (
        <CaptureView title={title} body={body} photos={photos} author={author} url={url} />
      ) : (
        <BlogPreview title={title} body={body} photos={photos} />
      )}
    </div>
  );
}

/* --------------------------------------------------------------- connect */

function ConnectCard() {
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connect = async () => {
    if (!normalizeAddress(address)) {
      setError("Type your site's address first, like yourstudio.com.");
      return;
    }
    setBusy(true);
    setError(await connectWebsite(address));
    setBusy(false);
  };
  return (
    <div className="rounded-xl border border-dashed border-stone-300 p-5 text-center">
      <b className="font-display text-base text-stone-900">Connect your website</b>
      <p className="mx-auto mt-1 max-w-md text-[13.5px] text-stone-600">I&apos;ll read its name, menu, colors and fonts, so blog posts preview the way they&apos;ll look there.</p>
      <form
        className="mx-auto mt-3 flex max-w-sm gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void connect();
        }}
      >
        <input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="yoursite.com"
          aria-label="Your website address"
          inputMode="url"
          autoComplete="url"
          className="recessed min-w-0 flex-1 rounded-md border border-stone-300 px-3 py-2 text-base text-stone-900 placeholder:text-stone-500 sm:text-sm"
        />
        <button type="submit" disabled={busy} className="rounded-[10px] bg-stone-900 px-3.5 text-sm font-medium text-white disabled:opacity-60">
          {busy ? "Reading…" : "Connect"}
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-red-700">
          {error}
        </p>
      )}
      <p className="mt-3 text-[13px] text-stone-600">
        Can&apos;t connect it?{" "}
        <button type="button" className={link} onClick={() => saveSite({ view: "shot" })}>
          Upload a screenshot or video
        </button>{" "}
        of a post on your blog instead, or use the{" "}
        <button type="button" className={link} onClick={() => saveSite({ view: "plain" })}>
          simple page
        </button>
        .
      </p>
    </div>
  );
}

/** Text colors for the site's header: the page's own where they read on its band, else light or dark ink. */
export function headerColors(site: SiteInfo): { bg: string; fg: string; mut: string; acc: string } {
  const bg = site.band ?? site.bg;
  const ink = contrastOf("#ffffff", bg) >= contrastOf("#1b1b1b", bg) ? "#ffffff" : "#1b1b1b";
  const fg = contrastOf(site.fg, bg) >= 4.5 ? site.fg : ink;
  const mut = contrastOf(site.mut, bg) >= 3 ? site.mut : fg;
  const acc = contrastOf(site.acc, bg) >= 3 ? site.acc : fg;
  return { bg, fg, mut, acc };
}

function ConnectedPage({ title, body, photos, author, url }: { title: string; body: string; photos: Photo[]; author: string; url: string }) {
  const { site } = useSite();
  useEffect(() => {
    void loadGoogleFont(site?.head, { w: 700 });
    void loadGoogleFont(site?.body);
  }, [site?.head, site?.body]);
  if (!site) return null;
  const generic = site.serif ? "Georgia, serif" : "system-ui, sans-serif";
  const family = (f: string | null) => (f ? `"${f}", ${generic}` : generic);
  const look: BlogLook = {
    text: { fontFamily: family(site.body), color: site.fg, fontSize: 16, lineHeight: 1.7 },
    heading: { fontFamily: family(site.head), color: site.fg, fontWeight: 700, lineHeight: 1.2 },
    photo: {},
    gap: 18,
  };
  const [lead, ...rest] = photos;
  const bar = headerColors(site);
  return (
    <Browser url={url} bg={site.bg}>
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-4" style={{ background: bar.bg, borderBottom: `1px solid ${site.mut}33` }}>
        <b style={{ fontFamily: family(site.head), color: bar.fg, fontSize: 18 }}>{site.name}</b>
        <nav className="flex flex-wrap gap-4 text-[13px]" style={{ fontFamily: family(site.body), color: bar.mut }}>
          {(site.nav.length ? site.nav : [site.section, "About"]).map((n) => (
            <span key={n} style={n === site.section ? { color: bar.acc, fontWeight: 600 } : undefined}>
              {n}
            </span>
          ))}
        </nav>
      </header>
      <article className="mx-auto max-w-[640px] px-5 py-8">
        <span className="text-[12px] font-semibold uppercase tracking-[0.12em]" style={{ color: site.acc, fontFamily: family(site.body) }}>
          {site.section}
        </span>
        <h1 className="mt-2" style={{ ...look.heading, fontSize: 32, margin: "8px 0 6px" }}>
          {title || "Untitled"}
        </h1>
        <div className="mb-5 text-[13px]" style={{ color: site.mut, fontFamily: family(site.body) }}>
          By {author} · {today()}
        </div>
        {lead && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={lead.src} alt={lead.alt} className="mb-6 block aspect-[3/2] w-full object-cover" />
        )}
        <BlogFlow body={body} photos={rest} look={look} />
      </article>
    </Browser>
  );
}

/* --------------------------------------------------------------- capture */

/** Upload or drop a screenshot or scrolling video of a post on the blog. */
export function CaptureDrop({ compact = false }: { compact?: boolean }) {
  const { reading, error } = useReading();
  const [over, setOver] = useState(false);
  if (reading) return <ReadingCard />;
  return (
    <label
      className={`block cursor-pointer rounded-xl border border-dashed text-center transition ${over ? "border-violet-500 bg-violet-50" : "border-stone-300"} ${compact ? "p-3" : "p-5"}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void readBlogCapture(e.dataTransfer.files[0]);
      }}
    >
      {!compact && <b className="font-display block text-base text-stone-900">Show me a post on your blog</b>}
      {!compact && (
        <p className="mx-auto mt-1 max-w-md text-[13.5px] text-stone-600">
          Upload a screenshot, or for long pages a short screen recording of you scrolling a post from top to bottom. I&apos;ll match the header, footer, fonts, sizes, spacing and colors.
        </p>
      )}
      {error && (
        <p role="alert" className="mx-auto mt-2 max-w-md text-[13px] text-red-700">
          {error}
        </p>
      )}
      <span className={`inline-flex min-h-9 items-center rounded-[10px] border border-stone-200 bg-surface px-3 text-sm font-medium text-stone-800 ${compact ? "" : "mt-3"}`}>
        Choose a screenshot or video
      </span>
      <input
        type="file"
        accept={CAPTURE_ACCEPT}
        className="sr-only"
        onChange={(e) => {
          void readBlogCapture(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <p className="mx-auto mt-2 max-w-md text-[12.5px] text-stone-500">
        It stays on this device at full quality. For videos, scroll slowly and steadily, and keep the window the same size. Works with iPhone, Samsung and Pixel screenshots and screen recordings (HEVC or H.264, MOV or MP4).
      </p>
    </label>
  );
}

export function ReadingCard() {
  const { reading } = useReading();
  if (!reading) return null;
  return (
    <div className="rounded-xl border border-dashed border-stone-300 p-5 text-center" role="status">
      <b className="font-display block text-[15px] text-stone-900">{reading.msg}</b>
      <span className="mx-auto mt-3 block h-1.5 max-w-xs overflow-hidden rounded-full bg-stone-200">
        <i className="block h-full rounded-full bg-[var(--comp,#17a398)] transition-[width]" style={{ width: `${Math.round(reading.pct * 100)}%` }} />
      </span>
      <p className="mt-2 text-[12.5px] text-stone-500">This stays on your device.</p>
    </div>
  );
}

function CaptureView({ title, body, photos, author, url }: { title: string; body: string; photos: Photo[]; author: string; url: string }) {
  const capture = useCapture();
  const { reading, error } = useReading();
  const [show, setShow] = useState<"post" | "page">("post");
  const [zoom, setZoom] = useState<"fit" | "actual">("fit");
  if (reading) return <ReadingCard />;
  if (capture === undefined) return <div className="h-40 animate-pulse rounded-xl bg-stone-100" aria-label="Opening your capture" />;
  if (!capture) return <CaptureDrop />;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Seg label="What to show" value={show} onChange={setShow} options={[["post", "Your post"], ["page", "Your page as captured"]]} />
        <Seg label="Size" value={zoom} onChange={setZoom} options={[["fit", "Fit"], ["actual", "Actual size"]]} />
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-red-700">
          {error} Your earlier capture is still in use.
        </p>
      )}
      <CapturePage capture={capture} show={show} zoom={zoom} title={title} body={body} photos={photos} author={author} url={url} />
      <FontPicker capture={capture} />
      <label className={`${link} inline-block cursor-pointer text-[13px]`}>
        Use another screenshot or video
        <input
          type="file"
          accept={CAPTURE_ACCEPT}
          className="sr-only"
          onChange={(e) => {
            void readBlogCapture(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
    </div>
  );
}

function useFonts(fonts: SiteFonts) {
  useEffect(() => {
    void loadGoogleFont(fonts.head, { w: fonts.headWeight, i: fonts.headItalic });
    void loadGoogleFont(fonts.body, { w: fonts.bodyWeight, i: fonts.bodyItalic });
  }, [fonts.head, fonts.headWeight, fonts.headItalic, fonts.body, fonts.bodyWeight, fonts.bodyItalic]);
}

/**
 * The post laid out at the captured page's own width, between the page's
 * real header and footer, then scaled to fit (or shown at actual size).
 */
function CapturePage({
  capture,
  show,
  zoom,
  title,
  body,
  photos,
  author,
  url,
}: {
  capture: LoadedCapture;
  show: "post" | "page";
  zoom: "fit" | "actual";
  title: string;
  body: string;
  photos: Photo[];
  author: string;
  url: string;
}) {
  const { fonts } = useSite();
  useFonts(fonts);
  const C = capture.measure;
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ scale: 1, height: 0 });
  useLayoutEffect(() => {
    const o = outer.current, i = inner.current;
    if (!o || !i) return;
    const measure = () => {
      const scale = zoom === "actual" ? 1 : Math.min(1, o.clientWidth / C.CW);
      setFit({ scale, height: Math.ceil(i.offsetHeight * scale) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(o);
    ro.observe(i);
    return () => ro.disconnect();
  }, [zoom, C.CW]);
  const hS: CSSProperties = {
    fontFamily: `"${fonts.head ?? "Inter"}", system-ui, sans-serif`,
    fontWeight: fonts.headWeight,
    fontStyle: fonts.headItalic ? "italic" : "normal",
    color: C.hc,
    lineHeight: 1.15,
  };
  const bS: CSSProperties = {
    fontFamily: `"${fonts.body ?? "Inter"}", system-ui, sans-serif`,
    fontWeight: fonts.bodyWeight,
    fontStyle: fonts.bodyItalic ? "italic" : "normal",
    fontSize: C.bs,
    lineHeight: `${C.lh}px`,
    color: C.fg,
  };
  const look: BlogLook = { text: bS, heading: { ...hS, fontSize: C.bs }, photo: {}, gap: C.lh };
  const [lead, ...rest] = photos;
  return (
    <Browser url={url} bg={C.bg}>
      <div ref={outer} className="overflow-x-auto">
        <div style={{ height: fit.height || undefined, width: zoom === "actual" ? C.CW : undefined }}>
          <div ref={inner} style={{ width: C.CW, background: C.bg, transform: `scale(${fit.scale})`, transformOrigin: "0 0" }}>
            {show === "page" ? (
              capture.full.map((u, j) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={u} src={u} alt={j ? "" : "Your page as captured"} className="block" style={{ width: C.CW }} />
              ))
            ) : (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={capture.head} alt="Your site's header" className="block" style={{ width: C.CW }} />
                <div style={{ marginLeft: C.colL, width: C.colW, paddingTop: C.lh * 1.5, paddingBottom: C.lh }}>
                  <h1 style={{ ...hS, fontSize: C.hs, textAlign: C.ha, margin: `0 0 ${Math.round(C.bs * 0.8)}px` }}>{title || "Untitled"}</h1>
                  <p style={{ ...bS, color: C.mut, fontSize: Math.round(C.bs * 0.85), textAlign: C.ha, margin: `0 0 ${C.lh}px` }}>
                    By {author} · {today()}
                  </p>
                  {lead && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={lead.src} alt={lead.alt} className="block w-full" style={{ marginBottom: C.lh }} />
                  )}
                  <BlogFlow body={body} photos={rest} look={look} />
                </div>
                {capture.foot && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={capture.foot} alt="Your site's footer" className="block" style={{ width: C.CW }} />
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </Browser>
  );
}

/* ----------------------------------------------------------------- fonts */

function Chips({ ranked, current, onPick }: { ranked: FontPick[]; current: string | null; onPick: (p: FontPick) => void }) {
  useEffect(() => {
    ranked.forEach((r) => previewFontName(r.f));
  }, [ranked]);
  return (
    <div className="flex flex-wrap gap-1.5">
      {ranked.map((r, j) => (
        <button
          key={r.f}
          type="button"
          aria-pressed={current === r.f}
          onClick={() => onPick(r)}
          className={`rounded-full border px-2.5 py-1 text-[13px] transition ${current === r.f ? "border-stone-900 bg-stone-900 text-white" : "border-stone-200 text-stone-800 hover:bg-stone-100"}`}
          style={{ fontFamily: `"${r.f}", serif` }}
        >
          {r.f}
          {j === 0 ? " · closest" : ""}
        </button>
      ))}
    </div>
  );
}

let namesCache: string[] | null = null;

function AnyFont({ label, onPick }: { label: string; onPick: (f: string) => void }) {
  const [names, setNames] = useState<string[]>(namesCache ?? []);
  const [value, setValue] = useState("");
  const [miss, setMiss] = useState(false);
  const id = `gf-${label.replace(/\W+/g, "-").toLowerCase()}`;
  const load = () => {
    if (namesCache) {
      // Another box may have fetched the list already.
      if (names !== namesCache) setNames(namesCache);
      return;
    }
    fontNames()
      .then((n) => {
        namesCache = n;
        setNames(n);
      })
      .catch(() => {});
  };
  const pick = () => {
    const f = findFont(names, value);
    setMiss(!f && !!value.trim());
    if (f) {
      onPick(f);
      setValue("");
    }
  };
  return (
    <div>
      <input
        list={id}
        value={value}
        onFocus={load}
        onChange={(e) => {
          setValue(e.target.value);
          setMiss(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            pick();
          }
        }}
        onBlur={() => value.trim() && pick()}
        placeholder="Or type any Google Font…"
        aria-label={label}
        autoComplete="off"
        spellCheck={false}
        className="recessed w-full max-w-xs rounded-md border border-stone-300 px-3 py-1.5 text-base text-stone-900 placeholder:text-stone-500 sm:text-sm"
      />
      <datalist id={id}>
        {names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      {miss && <p className="mt-1 text-[12.5px] text-red-700">I couldn&apos;t find a Google Font called that.</p>}
    </div>
  );
}

function FontPicker({ capture }: { capture: LoadedCapture }) {
  const { fonts } = useSite();
  const M = capture.fonts;
  const C = capture.measure;
  const setFonts = (change: Partial<SiteFonts>) => saveSite({ fonts: { ...fonts, ...change } });
  const sample = (f: string | null, italic: boolean) => ({ fontFamily: f ? `"${f}"` : undefined, fontStyle: italic ? "italic" : "normal" });
  return (
    <div className="grid gap-4 rounded-xl border border-stone-200 p-4 sm:grid-cols-2">
      <div className="min-w-0 space-y-2">
        <span className="block text-[13px] text-stone-600">
          Your headings → <b className="text-stone-900" style={sample(fonts.head, fonts.headItalic)}>{fonts.head ?? "not found"}</b>
          {fonts.headItalic ? " italic" : ""}
        </span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {capture.hcrop && <img src={capture.hcrop} alt="A heading from your page" className="max-h-16 max-w-full rounded border border-stone-200 object-contain" />}
        {M && M.head.length > 0 && <Chips ranked={M.head} current={fonts.head} onPick={(p) => setFonts({ head: p.f, headWeight: p.w, headItalic: p.i })} />}
        <AnyFont label="Try any Google Font for your headings" onPick={(f) => setFonts({ head: f })} />
        <div className="flex flex-wrap gap-2">
          <Seg label="Heading weight" value={fonts.headWeight >= 600 ? "700" : "400"} onChange={(v) => setFonts({ headWeight: Number(v) })} options={[["400", "Regular"], ["700", "Bold"]]} />
          <Seg label="Heading style" value={fonts.headItalic ? "1" : "0"} onChange={(v) => setFonts({ headItalic: v === "1" })} options={[["0", "Upright"], ["1", "Italic"]]} />
        </div>
      </div>
      <div className="min-w-0 space-y-2">
        <span className="block text-[13px] text-stone-600">
          Your body text → <b className="text-stone-900" style={sample(fonts.body, fonts.bodyItalic)}>{fonts.body ?? "not found"}</b>
          {fonts.bodyItalic ? " italic" : ""}
        </span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {capture.bcrop && <img src={capture.bcrop} alt="Body text from your page" className="max-h-20 max-w-full rounded border border-stone-200 object-contain" />}
        {M && M.body.length > 0 && <Chips ranked={M.body} current={fonts.body} onPick={(p) => setFonts({ body: p.f, bodyWeight: p.w, bodyItalic: p.i })} />}
        <AnyFont label="Try any Google Font for your body text" onPick={(f) => setFonts({ body: f, bodyWeight: 400 })} />
        <Seg label="Body style" value={fonts.bodyItalic ? "1" : "0"} onChange={(v) => setFonts({ bodyItalic: v === "1" })} options={[["0", "Upright"], ["1", "Italic"]]} />
      </div>
      <div className="space-y-2 sm:col-span-2">
        <p className="text-[13px] leading-snug text-stone-600">
          {M
            ? `Matched letter by letter against all ${M.all.toLocaleString("en-US")} Google Fonts families, closest first. `
            : "I couldn't read enough letters to match your fonts, so pick them here. "}
          {M?.bodyXh != null && M.bodyXh < 11 ? "Your text is small in this capture, so a zoomed-in screenshot or one from your phone will match more closely. " : ""}
          Connecting your site gives the exact fonts.
        </p>
        <div className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-stone-600">
          <span>Also matched:</span>
          {[C.bg, C.hc, C.fg, C.acc].map((x, i) => (
            <span key={i} title={x} className="inline-block h-4 w-4 rounded border border-stone-300" style={{ background: x }} />
          ))}
          <span>
            column {C.colW}px of {C.CW}px, headings {C.hs}px {C.ha === "center" ? "centered" : "left"}, text {C.bs}/{C.lh}px
          </span>
        </div>
      </div>
    </div>
  );
}
