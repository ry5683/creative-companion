"use client";

import { useSyncExternalStore } from "react";
import { isNativeApp } from "./nativeApp";

const never = () => () => undefined;

/** True inside the iPhone app (lib/nativeApp.ts). False on the server and in the first render, so pages hydrate the same. */
export function useNativeApp(): boolean {
  return useSyncExternalStore(never, isNativeApp, () => false);
}
