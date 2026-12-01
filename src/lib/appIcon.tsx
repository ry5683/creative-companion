import { ImageResponse } from "next/og";
import { MARK_COMPANION, MARK_YOU } from "@/components/icons";

/**
 * The app's icon for the Dock and home screens: the brand mark as the
 * brand guide sets it on the dark ground (mark-on-dark), filling the whole
 * square (the system rounds the corners). One icon for both appearances:
 * installed web apps can't switch icons with light and dark mode.
 */
export function appIcon(size: number): ImageResponse {
  const mark = Math.round(size * 0.64);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#121212" }}>
        <svg width={mark} height={mark} viewBox="0 0 44 44" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={MARK_YOU} stroke="#f4f4f2" strokeWidth={6} />
          <path d={MARK_COMPANION} stroke="#a7b4ff" strokeWidth={4} />
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
