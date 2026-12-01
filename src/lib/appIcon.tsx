import { ImageResponse } from "next/og";
import { MARK_COMPANION, MARK_YOU } from "@/components/icons";

/**
 * The app's icon for the Dock and home screens: the brand mark on the
 * paper-white ground, filling the whole square (the system rounds the corners).
 */
export function appIcon(size: number): ImageResponse {
  const mark = Math.round(size * 0.64);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#f7f7f5" }}>
        <svg width={mark} height={mark} viewBox="0 0 44 44" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={MARK_YOU} stroke="#141414" strokeWidth={6} />
          <path d={MARK_COMPANION} stroke="#4f5fd6" strokeWidth={4} />
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
