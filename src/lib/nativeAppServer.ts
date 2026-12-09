import { headers } from "next/headers";
import { NATIVE_APP_AGENT } from "./nativeApp";

/** True when the page is being made for the iPhone app (its user agent says so, capacitor.config.ts). Server only. */
export async function forNativeApp(): Promise<boolean> {
  return (await headers()).get("user-agent")?.includes(NATIVE_APP_AGENT) === true;
}
