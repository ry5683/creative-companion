import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { DIRECT_POSTING } from "@/lib/social/directPosting";

/** It reads the connected accounts, so it waits for direct posting (lib/social/directPosting.ts). Until then, Home. */
export default function Layout({ children }: { children: ReactNode }) {
  if (!DIRECT_POSTING) redirect("/");
  return children;
}
