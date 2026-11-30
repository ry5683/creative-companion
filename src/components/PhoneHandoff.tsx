"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { api, copyText, jsonRequest } from "@/lib/client";
import { useHosted } from "@/lib/useHosted";
import { Collapsible } from "./brand";
import { CopyIcon } from "./icons";
import { Button } from "./ui";

type Kit = { url: string; expiresAt: string | null; svg: string };

/**
 * Hands the social post to the photographer's phone: makes a post kit and
 * shows its link as a QR code to scan. The kit holds the caption and the
 * post's photos and works without signing in until it expires.
 */
/** "Show the QR code", said or typed: makes the kit as if the button were pressed. */
export const SHOW_QR_EVENT = "cc-show-qr";

export function PhoneHandoff({ projectId }: { projectId: string }) {
  const hosted = useHosted();
  const [kit, setKit] = useState<Kit | null>(null);
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const make = async () => {
    setMaking(true);
    setError(null);
    try {
      const result = await api<{ path: string; expiresAt: string | null }>(
        `/api/projects/${projectId}/kit`,
        jsonRequest("POST", {}),
      );
      const url = new URL(result.path, window.location.origin).href;
      // Dark squares on white whatever the theme: phone cameras read that best.
      const svg = await QRCode.toString(url, {
        type: "svg",
        margin: 2,
        errorCorrectionLevel: "M",
        color: { dark: "#141414", light: "#ffffff" },
      });
      setKit({ url, expiresAt: result.expiresAt, svg });
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setMaking(false);
    }
  };

  useEffect(() => {
    const onShow = () => {
      if (!hosted) window.open(`/kit?project=${encodeURIComponent(projectId)}`, "_blank", "noopener,noreferrer");
      else if (!making) void make();
    };
    window.addEventListener(SHOW_QR_EVENT, onShow);
    return () => window.removeEventListener(SHOW_QR_EVENT, onShow);
  });

  // Locally, a phone can't reach this computer's private server: open the kit here instead.
  if (!hosted) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-surface p-3 sm:p-4">
        <div>
          <p className="text-sm font-medium text-stone-900">Post kit</p>
          <p className="text-xs text-stone-500">
            Photos in order and the caption, ready to share or AirDrop to your
            phone.
          </p>
        </div>
        <a
          className="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium text-violet-700 hover:bg-stone-100 sm:min-h-9"
          href={`/kit?project=${encodeURIComponent(projectId)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Open the post kit
        </a>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-stone-200 bg-surface p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-stone-900">
            Post from your phone
          </p>
          <p className="text-xs text-stone-500">
            Photos and caption, ready to share to Instagram or any app.
          </p>
        </div>
        <Button
          variant={kit ? "quiet" : "primary"}
          disabled={making}
          onClick={() => void make()}
        >
          {making
            ? "Making your kit…"
            : kit
              ? "Make a fresh link"
              : "Show the QR code"}
        </Button>
      </div>
      {error && (
        <p className="cc-rise mt-2 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      <Collapsible open={kit !== null}>
        {kit && (
          <div className="mt-3 flex flex-col items-center gap-3 sm:flex-row sm:items-start">
            <div
              className="h-44 w-44 shrink-0 overflow-hidden rounded-lg border border-stone-200 bg-white p-1"
              role="img"
              aria-label="QR code for the post kit"
              dangerouslySetInnerHTML={{ __html: kit.svg }}
            />
            <div className="space-y-2 text-sm text-stone-700">
              <>
                <p>
                  Scan it with your phone&apos;s camera. On your phone, copy the
                  caption, then share the photos to Instagram or any app.
                </p>
                <p className="text-xs text-stone-500">
                  Anyone with this link can see the kit until{" "}
                  {new Date(kit.expiresAt ?? "").toLocaleString(undefined, {
                    weekday: "short",
                    hour: "numeric",
                    minute: "2-digit",
                  })}{" "}
                  (48 hours), so only share it with yourself.
                </p>
              </>
              <div className="flex flex-wrap gap-2">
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
