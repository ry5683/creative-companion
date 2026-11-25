"use client";

import { createContext, createElement, useContext, type ReactNode } from "react";

/**
 * Whether this is the hosted version (accounts, cloud storage) or the local
 * one. The root layout reads it on the server and passes it down, so pages
 * know from their first frame and never show the wrong storage wording.
 */
const Hosted = createContext(false);

export function HostedProvider({ hosted, children }: { hosted: boolean; children: ReactNode }) {
  return createElement(Hosted.Provider, { value: hosted }, children);
}

export function useHosted(): boolean {
  return useContext(Hosted);
}

/** Where saved work lives, for sentences such as "stored only ___". */
export function whereStored(isHosted: boolean): string {
  return isHosted ? "in your account" : "on this computer";
}
