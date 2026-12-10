"use client";

import { useEffect, useRef, useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import type { GalleryPreview } from "@/lib/gallery";
import { MAX_PHOTOS, PHOTO_ACCEPT } from "./sections";
import { Button, inputClass } from "./ui";
import { Collapsible } from "./brand";

/**
 * "Start from a client gallery", on New shoot. Paste the Pixieset, Pic-Time
 * or ShootProof link: the app reads the gallery's public title (it names the
 * shoot) and says how to download the photos from that service. Then the
 * photographer adds what they downloaded: a ZIP (New shoot opens it in the
 * browser, lib/zip.ts) or the photos themselves, which is how phones save
 * them. The app never signs in to the gallery or copies photos from it on
 * its own (lib/gallery.ts says why), so there is nothing to connect, and
 * the words here say so: people read a list of service names as "connect
 * your account" otherwise.
 */
export function GalleryStart({
  disabled,
  gallery,
  onGallery,
  onZip,
}: {
  disabled: boolean;
  /** The link read, kept by New shoot so it's saved with the shoot. */
  gallery: GalleryPreview | null;
  onGallery: (gallery: GalleryPreview | null) => void;
  /** What the photographer downloaded (a ZIP, or the photos), for New shoot to add. */
  onZip: (files: File[]) => void;
}) {
  const [open, setOpen] = useState(false);
  // The gallery last shown, so its panel can fold away after the link is removed.
  const [shown, setShown] = useState(gallery);
  if (gallery && gallery !== shown) setShown(gallery);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const zipPicker = useRef<HTMLInputElement>(null);

  // Opening the form puts the cursor in the link field.
  useEffect(() => {
    if (open && !gallery) field.current?.focus();
  }, [open, gallery]);

  async function read() {
    if (!link.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const reply = await api<{ gallery: GalleryPreview }>(
        "/api/gallery",
        jsonRequest("POST", { url: link }),
      );
      onGallery(reply.gallery);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function forget() {
    onGallery(null);
    setLink("");
    setOpen(false);
  }

  const zipInput = (
    <input
      ref={zipPicker}
      type="file"
      // The photos too, not only a ZIP: phones save a gallery's photos to the camera roll, and can't easily make a ZIP.
      accept={`.zip,application/zip,${PHOTO_ACCEPT}`}
      multiple
      className="sr-only"
      tabIndex={-1}
      aria-hidden
      onChange={(event) => {
        const chosen = Array.from(event.target.files ?? []);
        if (chosen.length) onZip(chosen);
        event.target.value = "";
      }}
    />
  );

  // Each panel unfolds in place (and folds away), so nothing below it jumps.
  return (
    <>
      {!open && !gallery && (
      <button
        type="button"
        disabled={disabled}
        aria-expanded={false}
        onClick={() => setOpen(true)}
        className="min-h-10 font-medium text-stone-900 underline underline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
      >
        From a client gallery link
      </button>
      )}
      <Collapsible open={open && !gallery} className="basis-full">
    <form
      // A link without https:// is fine here; the browser's own URL check would refuse it.
      noValidate
      className="space-y-2 rounded-xl bg-stone-100 px-3 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        void read();
      }}
    >
      <label
        htmlFor="gallery-link"
        className="block text-sm font-medium text-stone-800"
      >
        Gallery link
      </label>
      <p className="m-0 text-xs text-stone-600">
        Copy the gallery&apos;s address from your browser or the share button.
        No sign-in or account connection needed.
      </p>
      <input
        ref={field}
        id="gallery-link"
        type="url"
        inputMode="url"
        autoComplete="off"
        className={inputClass}
        value={link}
        maxLength={500}
        disabled={disabled || busy}
        placeholder="yourstudio.pixieset.com/sarahandtom"
        aria-describedby={error ? "gallery-error" : undefined}
        onChange={(event) => setLink(event.target.value)}
      />
      {error && (
        <p
          id="gallery-error"
          role="alert"
          className="cc-rise m-0 text-sm text-amber-900"
        >
          {error}
        </p>
      )}
      <div className="cc-actions">
        <Button
          variant="quiet"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
        >
          Not now
        </Button>
        <Button
          type="submit"
          variant="primary"
          disabled={disabled || busy || !link.trim()}
        >
          {busy ? "Reading…" : "Read link"}
        </Button>
      </div>
    </form>
      </Collapsible>
      <Collapsible open={!!gallery} className="basis-full">
        {shown && (
      <div
        className="space-y-3 rounded-xl bg-stone-100 px-3 py-3"
        role="group"
        aria-labelledby="gallery-title"
      >
        {zipInput}
        <p className="m-0">
          <span className="mr-2 font-mono fs-11 uppercase tracking-[0.06em] text-stone-500">
            {shown.serviceName}
          </span>
          <b id="gallery-title" className="font-semibold text-stone-900">
            {shown.title || "Client gallery"}
          </b>
        </p>
        {!shown.read && (
          <p className="m-0 text-sm text-stone-600">
            I couldn&apos;t open that page (it may be private), so I&apos;ll
            keep the link as it is.
          </p>
        )}
        <ol className="m-0 list-decimal space-y-1.5 pl-5 text-sm text-stone-800">
          <li>
            <a
              href={shown.url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-stone-900 underline underline-offset-2"
            >
              Open the gallery
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            .
          </li>
          <li>{shown.download}</li>
          <li>
            Add what you downloaded: the ZIP, or the photos themselves (on a
            phone they&apos;re in your camera roll). I&apos;ll take up to{" "}
            {MAX_PHOTOS}, and from a ZIP I spread them from first to last.
          </li>
        </ol>
        <p className="m-0 text-xs text-stone-600">
          There&apos;s no account to connect. I never sign in to your gallery
          or copy photos from it myself. You choose what comes in.
        </p>
        <div className="cc-actions">
          <Button variant="quiet" disabled={disabled} onClick={forget}>
            Remove link
          </Button>
          <Button
            variant="primary"
            disabled={disabled}
            onClick={() => zipPicker.current?.click()}
          >
            Choose the photos or ZIP
          </Button>
        </div>
      </div>
        )}
      </Collapsible>
    </>
  );
}
