"use client";

import { useEffect, useState } from "react";
import { api } from "./client";

let asked: Promise<boolean> | null = null;

/** Whether this is the hosted version (accounts, cloud storage) or the local one. Asked once per page load. */
function hosted(): Promise<boolean> {
  asked ??= api<{ hosted: boolean }>("/api/auth/me")
    .then((me) => me.hosted)
    .catch(() => false);
  return asked;
}

/** null until known, so nothing claims "this computer" or "your account" before it is. */
export function useHosted(): boolean | null {
  const [value, setValue] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void hosted().then((h) => live && setValue(h));
    return () => {
      live = false;
    };
  }, []);
  return value;
}

/** Where saved work lives, for sentences such as "stored only ___". */
export function whereStored(isHosted: boolean | null): string {
  return isHosted ? "in your account" : "on this computer";
}
