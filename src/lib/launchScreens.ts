/**
 * Launch screens for the app added to an iPhone or iPad Home Screen.
 *
 * iOS shows a picture while an installed web app starts. Without one it shows
 * plain white, and that happens more often than you'd think: iOS quietly
 * closes a Home Screen app that has been in the background for a while, and
 * opening it again starts it from scratch. So the app flashed bright white.
 *
 * The picture must match the screen's exact size in pixels, so there is one
 * per device size (and orientation), in the app's own ground color: cream, or
 * near-black when the phone is in dark mode. Plain on purpose: the app's own
 * welcome takes over from it without a jump.
 */

export type LaunchTheme = "light" | "dark";

/** The app's ground (--ground in globals.css), light and dark. */
export const LAUNCH_GROUND: Record<LaunchTheme, string> = { light: "#f4f1ea", dark: "#121210" };

/** Screen sizes in CSS pixels (portrait) and their pixel ratio. */
type Screen = { w: number; h: number; ratio: number; tablet?: boolean };

const SCREENS: Screen[] = [
  // iPhones
  { w: 440, h: 956, ratio: 3 }, // 16 Pro Max, 17 Pro Max
  { w: 402, h: 874, ratio: 3 }, // 16 Pro, 17, 17 Pro
  { w: 420, h: 912, ratio: 3 }, // Air
  { w: 430, h: 932, ratio: 3 }, // 14 Pro Max, 15 Plus/Pro Max, 16 Plus
  { w: 393, h: 852, ratio: 3 }, // 14 Pro, 15, 15 Pro, 16
  { w: 428, h: 926, ratio: 3 }, // 12/13 Pro Max, 14 Plus
  { w: 390, h: 844, ratio: 3 }, // 12, 13, 14, 16e
  { w: 375, h: 812, ratio: 3 }, // X, XS, 11 Pro, 12/13 mini
  { w: 414, h: 896, ratio: 3 }, // XS Max, 11 Pro Max
  { w: 414, h: 896, ratio: 2 }, // XR, 11
  { w: 414, h: 736, ratio: 3 }, // 8 Plus
  { w: 375, h: 667, ratio: 2 }, // 8, SE (2nd and 3rd)
  { w: 320, h: 568, ratio: 2 }, // SE (1st)
  // iPads (they open in either orientation)
  { w: 1032, h: 1376, ratio: 2, tablet: true }, // Pro 13" (M4)
  { w: 1024, h: 1366, ratio: 2, tablet: true }, // Pro 12.9", Air 13"
  { w: 834, h: 1210, ratio: 2, tablet: true }, // Pro 11" (M4)
  { w: 834, h: 1194, ratio: 2, tablet: true }, // Pro 11", Air 11"
  { w: 820, h: 1180, ratio: 2, tablet: true }, // Air (4th, 5th), 10th gen
  { w: 810, h: 1080, ratio: 2, tablet: true }, // 9th gen
  { w: 768, h: 1024, ratio: 2, tablet: true }, // mini 5th, older 9.7"
  { w: 744, h: 1133, ratio: 2, tablet: true }, // mini 6th, 7th
];

/** Bump when the launch pictures change, so iOS fetches the new ones. */
export const LAUNCH_VERSION = 1;

/** Every allowed picture size in device pixels, as "width x height". */
export const LAUNCH_SIZES: ReadonlySet<string> = new Set(
  SCREENS.flatMap((s) => {
    const portrait = `${s.w * s.ratio}x${s.h * s.ratio}`;
    return s.tablet ? [portrait, `${s.h * s.ratio}x${s.w * s.ratio}`] : [portrait];
  }),
);

export const launchThemeOf = (value: string | null | undefined): LaunchTheme | null =>
  value === "light" || value === "dark" ? value : null;

export const launchPath = (theme: LaunchTheme, width: number, height: number) =>
  `/launch/${theme}/${width}x${height}?v=${LAUNCH_VERSION}`;

/** For the root layout's metadata: appleWebApp.startupImage. */
export function launchImages(): { url: string; media: string }[] {
  const images: { url: string; media: string }[] = [];
  for (const s of SCREENS) {
    const orientations: ("portrait" | "landscape")[] = s.tablet ? ["portrait", "landscape"] : ["portrait"];
    for (const orientation of orientations) {
      const [pw, ph] = orientation === "portrait" ? [s.w * s.ratio, s.h * s.ratio] : [s.h * s.ratio, s.w * s.ratio];
      for (const theme of ["light", "dark"] as const) {
        images.push({
          url: launchPath(theme, pw, ph),
          media:
            `(device-width: ${s.w}px) and (device-height: ${s.h}px) and (-webkit-device-pixel-ratio: ${s.ratio}) ` +
            `and (orientation: ${orientation}) and (prefers-color-scheme: ${theme})`,
        });
      }
    }
  }
  return images;
}
