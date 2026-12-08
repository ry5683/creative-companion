import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { DIRECT_POSTING } from "@/lib/social/directPosting";
import { SHOW_ANALYTICS } from "@/lib/showAnalytics";

/** It reads the connected accounts, so it waits for direct posting (lib/social/directPosting.ts), and analytics are hidden for now (lib/showAnalytics.ts). Until both are on, Home. */
export default function Layout({ children }: { children: ReactNode }) {
  if (!DIRECT_POSTING || !SHOW_ANALYTICS) redirect("/");
  return children;
}
