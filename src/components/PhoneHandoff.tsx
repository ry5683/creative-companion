"use client";

import QRCode from "qrcode";
import { useRef } from "react";
import { api, jsonRequest } from "@/lib/client";
import { destinationId, type Destination } from "@/lib/postTo";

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
  const fresh = async (): Promise<Kit> => {
    let current = kit.current;
    if (!current || (current.expiresAt && Date.parse(current.expiresAt) < Date.now() + 60_000)) {
      const result = await api<{ path: string; expiresAt: string | null }>(`/api/projects/${projectId}/kit`, jsonRequest("POST", {}));
      current = { url: new URL(result.path, window.location.origin).href, expiresAt: result.expiresAt };
      kit.current = current;
    }
    return current;
  };
  return {
    /** Opening on one app. */
    make: async (to: Destination): Promise<{ svg: string; link: string }> => {
      const link = kitLinkFor((await fresh()).url, to);
      return { svg: await qrSvg(link), link };
    },
    /** Opening on the app tiles, for whichever app you pick on the phone. */
    makeAll: async (): Promise<{ svg: string; link: string }> => {
      const link = (await fresh()).url;
      return { svg: await qrSvg(link), link };
    },
  };
}
