"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { Button } from "./ui";

/**
 * The bar at the top of the hosted version: the app's name, who is signed in
 * and a way out. It keeps its height while loading, so the page does not jump.
 */
export function AccountBar() {
  const [email, setEmail] = useState<string | null>(null);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    api<{ hosted: boolean; email?: string | null }>("/api/auth/me")
      .then((me) => setEmail(me.email ?? null))
      .catch(() => setEmail(null));
  }, [pathname]);

  async function signOut() {
    try {
      await api("/api/auth/sign-out", { method: "POST" });
    } finally {
      setEmail(null);
      router.replace("/sign-in");
      router.refresh();
    }
  }

  return (
    <div className="sticky top-0 z-10 border-b border-stone-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-3 px-4 text-sm">
        <Link href="/" className="shrink-0 font-semibold text-stone-900">
          Creative Companion
        </Link>
        {email && (
          <div className="flex min-w-0 items-center gap-1">
            <span className="hidden min-w-0 truncate text-stone-600 sm:inline" title={email}>
              {email}
            </span>
            <Button variant="quiet" className="shrink-0 whitespace-nowrap" onClick={signOut}>
              Sign out
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
