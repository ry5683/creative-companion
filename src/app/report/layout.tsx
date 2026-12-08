import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { SHOW_ANALYTICS } from "@/lib/showAnalytics";

/** The monthly report is hidden for now (lib/showAnalytics.ts). Until it's back, Home. */
export default function Layout({ children }: { children: ReactNode }) {
  if (!SHOW_ANALYTICS) redirect("/");
  return children;
}
