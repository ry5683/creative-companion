"use client";

import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import { api, copyText, jsonRequest } from "@/lib/client";
import { cleanPlatforms, type Platform } from "@/lib/platforms";
import { destinationId, destinationLabel, destinationName, destinationsFor, type Destination } from "@/lib/postTo";
import type { Project } from "@/lib/types";
import { TARGET_NAMES } from "@/lib/shareToApp";
import { useHosted } from "@/lib/useHosted";
import { Collapsible } from "./brand";
import { CopyIcon } from "./icons";
import { BrandMark } from "./platformIcons";
import { Button } from "./ui";

/** "Show the QR code", said or typed: opens the picker, or the QR code when there is only one place to post. */
export const SHOW_QR_EVENT = "cc-show-qr";

/** A kit's link, made once and reused for every app picked while it lasts. */
type Kit = { url: string; expiresAt: string | null };

/** The kit's address, opening on one app (`to`). */
export const kitLinkFor = (base: string, to: Destination) => `${base}&to=${encodeURIComponent(destinationId(to))}`;

/** A QR code drawn as SVG: dark squares on white whatever the theme, since phone cameras read that best. */
export function qrSvg(text: string): Promise<string> {
  return QRCode.toString(text, { type: "svg", margin: 2, errorCorrectionLevel: "M", color: { dark: "#141414", light: "#ffffff" } });
}

/**
 * Makes the QR code that hands a shoot's approved posts to the phone,
 * opening on one app. The kit (its link) is made once and reused for every
 * app picked while it lasts; a fresh one only once the old one runs out.
 */
export function usePostKitQr(projectId: string) {
  const kit = useRef<Kit | null>(null);
  return {
    make: async (to: Destination): Promise<{ svg: string; link: string }> => {
      let current = kit.current;
      if (!current || (current.expiresAt && Date.parse(current.expiresAt) < Date.now() + 60_000)) {
        const result = await api<{ path: string; expiresAt: string | null }>(`/api/projects/${projectId}/kit`, jsonRequest("POST", {}));
        current = { url: new URL(result.path, window.location.origin).href, expiresAt: result.expiresAt };
        kit.current = current;
      }
      const link = kitLinkFor(current.url, to);
      return { svg: await qrSvg(link), link };
    },
  };
}

/**
 * Hands the shoot's approved posts to the photographer's phone. First they
 * pick where it's going (Instagram post, Instagram story, TikTok and so on);
 * then a QR code appears whose link opens the phone's post kit on exactly
 * that, one tap from the app. The kit holds the captions and photos and
 * works without signing in until it expires.
 */
export function PhoneHandoff({ project }: { project: Project }) {
  const hosted = useHosted();
  const [platforms, setPlatforms] = useState<Platform[]>(["instagram"]);
  const [chosen, setChosen] = useState<Destination | null>(null);
  const [kit, setKit] = useState<Kit | null>(null);
  const [svg, setSvg] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const picker = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    api<{ settings: { platforms?: unknown } }>("/api/settings")
      .then(({ settings }) => {
        if (!cancelled) setPlatforms(cleanPlatforms(settings.platforms));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const destinations = destinationsFor(platforms, { post: !!project.carousel?.approved, tiktok: !!project.reel?.approved });
  const localLink = (to: Destination) => kitLinkFor(`/kit?project=${encodeURIComponent(project.id)}`, to);

  const qr = usePostKitQr(project.id);

  const pick = async (to: Destination) => {
    // Locally, a phone can't reach this computer's private server: open the kit here instead.
    if (!hosted) {
      window.open(localLink(to), "_blank", "noopener,noreferrer");
      return;
    }
    setChosen(to);
    setSvg(null);
    setCopied(false);
    setError(null);
    setMaking(true);
    try {
      const made = await qr.make(to);
      setKit({ url: made.link, expiresAt: null });
      setSvg(made.svg);
    } catch (cause) {
      setError((cause as Error).message);
      setChosen(null);
    } finally {
      setMaking(false);
    }
  };

  useEffect(() => {
    const onShow = () => {
      if (destinations.length === 1) void pick(destinations[0]);
      else picker.current?.querySelector("button")?.focus();
    };
    window.addEventListener(SHOW_QR_EVENT, onShow);
    return () => window.removeEventListener(SHOW_QR_EVENT, onShow);
  });

  if (destinations.length === 0) return null;
  const showing = chosen !== null && svg !== null && kit !== null;

  return (
    <div className="rounded-xl border border-stone-200 bg-surface p-3 sm:p-4">
      <p className="text-sm font-medium text-stone-900">Post from your phone</p>
      <p className="text-xs text-stone-500">
        {showing ? "Scan it with your phone's camera." : "Where is it going? Pick one, then scan the code with your phone."}
      </p>
      {!showing && (
        <div
          ref={picker}
          className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2"
          role="group"
          aria-label="Where to post"
        >
          {destinations.map((to) => (
            <button
              key={destinationId(to)}
              type="button"
              disabled={making}
              className="cc-b inline-flex min-h-11 items-center justify-start gap-2 text-left"
              onClick={() => void pick(to)}
            >
              <BrandMark brand={to.app} size={16} tooSmall="hide" />
              <span className="min-w-0 truncate">
                {making && chosen && destinationId(chosen) === destinationId(to) ? "Making your code…" : destinationLabel(to)}
              </span>
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="cc-rise mt-2 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      <Collapsible open={!!showing}>
        {chosen && svg && kit && (
          <div className="mt-3 flex flex-col items-center gap-3 sm:flex-row sm:items-start">
            <div
              className="h-44 w-44 shrink-0 overflow-hidden rounded-lg border border-stone-200 bg-white p-1"
              role="img"
              aria-label={`QR code to post to ${destinationName(chosen)} from your phone`}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
            <div className="min-w-0 space-y-2 text-sm text-stone-700">
              <p className="flex items-center gap-2 font-medium text-stone-900">
                <BrandMark brand={chosen.app} size={16} tooSmall="hide" /> {destinationLabel(chosen)}
              </p>
              <p>
                Your phone opens straight to it. One tap copies the {chosen.as === "story" ? "words" : "caption"} and hands{" "}
                {TARGET_NAMES[chosen.app]} the photos. If the app isn&apos;t on your phone, it shows you where to get it.
              </p>
              <p className="text-xs text-stone-500">Works for 48 hours. Anyone with the link can see it, so keep it to yourself.</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="quiet" onClick={() => setChosen(null)}>
                  Pick another app
                </Button>
                <Button
                  variant="quiet"
                  onClick={() =>
                    void copyText(kit.url)
                      .then(() => setCopied(true))
                      .catch(() => undefined)
                  }
                >
                  <CopyIcon /> {copied ? "Link copied" : "Copy the link"}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Collapsible>
    </div>
  );
}
