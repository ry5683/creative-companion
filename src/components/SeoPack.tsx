"use client";

import { useState } from "react";
import { api, copyText, jsonRequest } from "@/lib/client";
import { SEO_LIMITS, blogPhotoIds, seoChecks, seoToText, slugify } from "@/lib/seo";
import type { BlogSeo, Project } from "@/lib/types";
import { Button, Hint, inputClass } from "./ui";
import type { WorkspaceActions } from "./Workspace";

/**
 * The blog post's SEO pack, under the post: how it shows up in Google (a
 * small search result), the words for the website's SEO boxes, a
 * description of each photo, and plain checks. Written by the AI on a tap
 * (lib/seoServer.ts) and edited here; editing it keeps the post approved.
 */
export function SeoPack({
  project,
  actions,
  photoSrc,
}: {
  project: Project;
  actions: WorkspaceActions;
  photoSrc: (photoId: string) => string;
}) {
  const blog = project.blog;
  const seo = blog?.seo;
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  if (!blog) return null;
  const busy = actions.busy === "seo";
  const write = () =>
    void actions
      .run("seo", () => api<{ project: Project }>(`/api/projects/${project.id}/seo`, jsonRequest("POST", {})))
      .then((ok) => ok && setOpen(true));
  const change = (patch: Partial<BlogSeo>) => {
    if (!seo) return;
    const next = { ...seo, ...patch };
    actions.edit({ blog: { seo: next } }, (draft) => {
      if (draft.blog) draft.blog.seo = next;
    });
  };
  const photos = blogPhotoIds(project);
  const checks = seoChecks(project);
  const done = checks.filter((c) => c.ok).length;
  const count = (text: string, max: number) => (
    <span className={[...text].length > max ? "text-amber-800" : "text-stone-500"}>
      {[...text].length}/{max}
    </span>
  );

  return (
    <section aria-labelledby="seo-title" className="grid gap-3 rounded-xl border border-[var(--field-edge)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id="seo-title" className="m-0 font-semibold text-[var(--ink)]">
            Found on Google
          </h3>
          <p className="m-0 text-sm text-stone-600">
            {seo ? `${done} of ${checks.length} looking good.` : "The words search engines read, and a description of each photo."}
          </p>
        </div>
        {seo ? (
          <Button aria-expanded={open} aria-controls="seo-body" onClick={() => setOpen(!open)}>
            {open ? "Hide" : "Show and edit"}
          </Button>
        ) : (
          <Button variant="primary" disabled={busy || actions.busy !== null} onClick={write}>
            {busy ? "Writing…" : "Write my SEO pack"}
          </Button>
        )}
      </div>

      {seo && open && (
        <div id="seo-body" className="cc-rise grid gap-4">
          {/* How the post could look in Google's results. */}
          <div className="rounded-lg bg-[var(--raised)] p-3" aria-label="How it could look on Google">
            <p className="m-0 truncate text-xs text-stone-600">yourwebsite.com › {seo.slug || "…"}</p>
            <p className="m-0 mt-0.5 fs-17 font-medium leading-snug text-[var(--ink)]">
              {[...seo.seoTitle].length > SEO_LIMITS.title.max ? `${[...seo.seoTitle].slice(0, SEO_LIMITS.title.max - 1).join("")}…` : seo.seoTitle || "…"}
            </p>
            <p className="m-0 mt-0.5 text-sm text-stone-700">
              {[...seo.description].length > SEO_LIMITS.description.max
                ? `${[...seo.description].slice(0, SEO_LIMITS.description.max - 1).join("")}…`
                : seo.description}
            </p>
          </div>

          <ul className="m-0 grid list-none gap-1 p-0">
            {checks.map((check) => (
              <li key={check.text} className="flex gap-2 text-sm">
                <span aria-hidden className={check.ok ? "text-emerald-700" : "text-amber-700"}>
                  {check.ok ? "✓" : "○"}
                </span>
                <span className="sr-only">{check.ok ? "Done: " : "To do: "}</span>
                <span className="text-stone-700">{check.text}</span>
              </li>
            ))}
          </ul>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm text-stone-700">
              <span className="flex justify-between gap-2">
                Search phrase <span className="text-stone-500">what people type</span>
              </span>
              <input className={inputClass} value={seo.keyword} maxLength={100} onChange={(e) => change({ keyword: e.target.value })} />
            </label>
            <label className="grid gap-1 text-sm text-stone-700">
              <span className="flex justify-between gap-2">
                Web address ending <span className="text-stone-500">letters and dashes</span>
              </span>
              <input
                className={inputClass}
                value={seo.slug}
                maxLength={SEO_LIMITS.slug}
                autoCapitalize="none"
                spellCheck={false}
                onChange={(e) => change({ slug: e.target.value.toLowerCase().replace(/\s+/g, "-") })}
                onBlur={(e) => change({ slug: slugify(e.target.value) })}
              />
            </label>
            <label className="grid gap-1 text-sm text-stone-700 sm:col-span-2">
              <span className="flex justify-between gap-2">
                Search title {count(seo.seoTitle, SEO_LIMITS.title.max)}
              </span>
              <input className={inputClass} value={seo.seoTitle} maxLength={120} onChange={(e) => change({ seoTitle: e.target.value })} />
            </label>
            <label className="grid gap-1 text-sm text-stone-700 sm:col-span-2">
              <span className="flex justify-between gap-2">
                Description {count(seo.description, SEO_LIMITS.description.max)}
              </span>
              <textarea
                className={`${inputClass} min-h-20`}
                value={seo.description}
                maxLength={320}
                onChange={(e) => change({ description: e.target.value })}
              />
            </label>
          </div>

          {photos.length > 0 && (
            <div className="grid gap-2">
              <h4 className="m-0 text-sm font-semibold text-[var(--ink)]">Photo descriptions</h4>
              <Hint>Paste each into the photo&apos;s “alt text” box on your website. Screen readers read them aloud, and Google reads them too.</Hint>
              <ul className="m-0 grid list-none gap-2 p-0">
                {photos.map((id, index) => (
                  <li key={id} className="flex items-start gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a small thumbnail of the photo being described */}
                    <img src={photoSrc(id)} alt="" className="h-14 w-14 shrink-0 rounded-md object-cover" />
                    <label className="grid flex-1 gap-1 text-sm text-stone-700">
                      <span className="flex justify-between gap-2">
                        Photo {index + 1} {count(seo.alt[id] ?? "", SEO_LIMITS.alt)}
                      </span>
                      <textarea
                        className={`${inputClass} min-h-14`}
                        value={seo.alt[id] ?? ""}
                        maxLength={300}
                        onChange={(e) => change({ alt: { ...seo.alt, [id]: e.target.value } })}
                      />
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="quiet" disabled={actions.busy !== null} onClick={write}>
              {busy ? "Writing…" : "Write it again from the post"}
            </Button>
            <Button
              onClick={() =>
                copyText(seoToText(project))
                  .then(() => setCopied(true))
                  .catch(() => setCopied(false))
              }
            >
              <span key={copied ? "copied" : "copy"} className="cc-appear-now">
                {copied ? "Copied" : "Copy it all"}
              </span>
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
