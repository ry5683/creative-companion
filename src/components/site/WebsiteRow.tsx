"use client";

import { useState } from "react";
import { connectWebsite, disconnectWebsite, readBlogCapture, useReading } from "@/lib/site/actions";
import { CAPTURE_ACCEPT } from "@/lib/site/capture";
import { normalizeAddress } from "@/lib/site/read";
import { forgetCapture, useCapture, useSite } from "@/lib/site/store";
import { CaptureDrop, ReadingCard } from "./SitePreview";

const smallBtn = "inline-flex min-h-10 cursor-pointer items-center rounded-[10px] border border-stone-200 px-3 text-sm font-medium text-stone-800 hover:bg-stone-100 sm:min-h-8";
const hint = "mt-1.5 text-[13.5px] leading-snug text-stone-600";

/**
 * Settings, Website: connect the photographer's site, or keep a capture of
 * a post on their blog, so blog previews look like their own pages. Kept
 * as soon as it's done, apart from the save bar.
 */
export function WebsiteRow() {
  const { site, fonts } = useSite();
  const capture = useCapture();
  const { reading, error: captureError } = useReading();
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connect = async () => {
    if (!normalizeAddress(address)) {
      setError("Type your site's address, like yourstudio.com.");
      return;
    }
    setBusy(true);
    const e = await connectWebsite(address);
    setBusy(false);
    setError(e);
    if (!e) setAddress("");
  };
  return (
    <div className="space-y-3">
      {site ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-stone-700">
            Connected to <b className="font-medium text-stone-900">{site.host}</b>
            {site.head || site.body ? ` · fonts ${[...new Set([site.head, site.body].filter(Boolean))].join(" and ")}` : ""}
          </span>
          <button type="button" className={smallBtn} onClick={disconnectWebsite}>
            Disconnect
          </button>
        </div>
      ) : (
        <form
          className="flex max-w-sm gap-2"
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
            className="recessed min-w-0 flex-1 rounded-md border border-[var(--field-edge)] px-3 py-2 text-base text-stone-900 placeholder:text-stone-500 sm:text-sm"
          />
          <button type="submit" disabled={busy} className={smallBtn}>
            {busy ? "Reading…" : "Connect"}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-red-700">
          {error}
        </p>
      )}
      {capture && captureError && !reading && (
        <p role="alert" className="text-[13px] text-red-700">
          {captureError} Your earlier capture is still in use.
        </p>
      )}
      {reading ? (
        <ReadingCard />
      ) : capture ? (
        <div className="flex flex-wrap items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={capture.head} alt="Your blog's header, from your capture" className="h-10 max-w-[12rem] rounded border border-stone-200 object-cover object-top" />
          <span className="text-sm text-stone-700">
            From your {capture.measure.kind === "video" ? "video" : "screenshot"}
            {fonts.head || fonts.body ? ` · ${[...new Set([fonts.head, fonts.body].filter(Boolean))].join(" and ")}` : ""}
          </span>
          <label className={smallBtn}>
            Replace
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
          <button type="button" className={smallBtn} onClick={() => void forgetCapture()}>
            Remove
          </button>
        </div>
      ) : capture === undefined ? null : (
        <CaptureDrop compact />
      )}
      <p className={hint}>
        Blog posts preview on your own site. Connect it, or show me a screenshot or a scrolling screen recording of a post on your blog. Kept straight away, on this device.
      </p>
    </div>
  );
}
