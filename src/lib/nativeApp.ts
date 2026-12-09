/**
 * The iPhone app (docs/ios-app.md): the same site, opened inside a thin
 * native shell (Capacitor, folder ios/). Everything here does nothing in a
 * browser, so the website is unchanged. In the app it swaps the few things
 * a web view can't do well for the phone's own:
 *
 * - photos go to the real share sheet (Instagram and friends, Save Images),
 * - notifications come through Apple's push service instead of Web Push,
 * - Stripe opens in an in-app Safari sheet, and the plan updates on return,
 * - the status bar follows the app's light or dark look.
 *
 * The native plugins are loaded only inside the app (dynamic imports), so
 * browsers never download them.
 */

/** Added to the app's user agent (capacitor.config.ts), so the server can tell too (lib/nativeAppServer.ts). */
export const NATIVE_APP_AGENT = "CreativeCompanioniOS";

type CapacitorGlobal = { isNativePlatform?: () => boolean };

/** True inside the iPhone app, false in every browser (and on the server). */
export function isNativeApp(): boolean {
  if (typeof window === "undefined") return false;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  return cap?.isNativePlatform?.() === true;
}

/** "abc.jpg" with anything a file name can't hold taken out. */
function safeName(name: string, index: number): string {
  const clean = name.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "");
  return `${index + 1}-${clean || "file"}`;
}

function base64Of(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(file);
  });
}

/**
 * Opens the phone's own share sheet with these files: Instagram, TikTok,
 * Messages, Save Images and the rest. The files are written to the app's
 * cache first, because the share sheet takes files, not web data.
 * "canceled" when the sheet was closed without picking anything.
 */
export async function shareFilesNatively(files: File[]): Promise<"shared" | "canceled"> {
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([import("@capacitor/filesystem"), import("@capacitor/share")]);
  const folder = `share-${Date.now()}`;
  const uris: string[] = [];
  for (const [index, file] of files.entries()) {
    const written = await Filesystem.writeFile({
      path: `${folder}/${safeName(file.name, index)}`,
      data: await base64Of(file),
      directory: Directory.Cache,
      recursive: true,
    });
    uris.push(written.uri);
  }
  try {
    await Share.share({ files: uris });
    return "shared";
  } catch (error) {
    // The plugin rejects with "Share canceled" when the sheet is closed.
    if (/cancel/i.test((error as Error)?.message ?? "")) return "canceled";
    throw error;
  } finally {
    // The share sheet has its own copies by now.
    void Filesystem.rmdir({ path: folder, directory: Directory.Cache, recursive: true }).catch(() => undefined);
  }
}

/**
 * Opens a page in a Safari sheet over the app (Stripe's checkout and
 * billing pages), and calls `onClose` when the person taps Done.
 */
export async function openInSafariSheet(url: string, onClose: () => void): Promise<void> {
  const { Browser } = await import("@capacitor/browser");
  const handle = await Browser.addListener("browserFinished", () => {
    void handle.remove();
    onClose();
  });
  await Browser.open({ url, presentationStyle: "fullscreen" });
}

/** Where a device's Apple push token is kept: the push service's own address for it (lib/social/apns.ts). */
export const APNS_ENDPOINT_PREFIX = "https://api.push.apple.com/3/device/";

/** Whether Apple notifications are on for this app (the person allowed them). */
export async function nativePushAllowed(): Promise<"granted" | "denied" | "prompt"> {
  const { PushNotifications } = await import("@capacitor/push-notifications");
  const { receive } = await PushNotifications.checkPermissions();
  return receive === "granted" ? "granted" : receive === "denied" ? "denied" : "prompt";
}

/**
 * Asks the phone for notifications and returns this app's push token
 * address, or null when the person said no or Apple refused.
 */
export async function registerNativePush(): Promise<string | null> {
  const { PushNotifications } = await import("@capacitor/push-notifications");
  const { receive } = await PushNotifications.requestPermissions();
  if (receive !== "granted") return null;
  const token = new Promise<string | null>((resolve) => {
    const done = (value: string | null) => {
      void Promise.all(handles).then((all) => all.forEach((h) => h.remove()));
      resolve(value);
    };
    const handles = [
      PushNotifications.addListener("registration", ({ value }) => done(/^[0-9a-f]{32,200}$/i.test(value) ? value : null)),
      PushNotifications.addListener("registrationError", () => done(null)),
    ];
    // Apple answers within seconds; never leave the switch spinning.
    setTimeout(() => done(null), 15_000);
  });
  await PushNotifications.register();
  const value = await token;
  return value ? `${APNS_ENDPOINT_PREFIX}${value}` : null;
}

/** The token address this app last registered, kept so "off" can remove it. */
export const NATIVE_PUSH_KEY = "cc-native-push-endpoint";
