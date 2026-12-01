"use client";

import { useState } from "react";

/**
 * The living light (docs/design-brief.md, section 7): like YouTube's ambient
 * mode, a heavily blurred, enlarged copy of the shoot's photo glows dimly
 * behind the page and drifts slowly. When the photo changes it cross-fades.
 * It uses the small copy every photo already has, and sits behind
 * everything, so it never covers the work. Without a photo it shows nothing.
 */
export function AmbientLight({ src }: { src: string | null }) {
  // The photo shown now, and the one fading out under it.
  const [layers, setLayers] = useState<{ current: string | null; previous: string | null }>({ current: src, previous: null });
  if (src !== layers.current) setLayers({ current: src, previous: layers.current });

  return (
    <div aria-hidden className="cc-ambient">
      {layers.previous && (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={`was-${layers.previous}`} src={layers.previous} alt="" className="cc-ambient-photo" />
      )}
      {layers.current && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={layers.current}
          src={layers.current}
          alt=""
          className="cc-ambient-photo cc-ambient-in"
          decoding="async"
        />
      )}
    </div>
  );
}
