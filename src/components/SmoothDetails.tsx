"use client";

import { useEffect } from "react";
import { smoothDetails } from "@/lib/smoothDetails";

/** Makes every <details> open and close smoothly (lib/smoothDetails.ts). Renders nothing. */
export function SmoothDetails() {
  useEffect(() => smoothDetails(), []);
  return null;
}
