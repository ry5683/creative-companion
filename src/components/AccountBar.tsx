"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { Button } from "./ui";

/** Shows who is signed in, with a way out. Hidden in the local version, which has no accounts. */
export function AccountBar() {
  const [email, setEmail] = useState<string | null>(null);
  const router = useRouter();

  useEffect(() => {
    api<{ hosted: boolean; email?: string | null }>("/api/auth/me")
      .then((me) => setEmail(me.hosted ? (me.email ?? null) : null))
      .catch(() => setEmail(null));
  }, []);

  if (!email) return null;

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
    <div className="border-b border-stone-200 bg-white">
      <div className="mx-auto flex max-w-3xl items-center justify-end gap-3 px-4 py-2 text-sm text-stone-600">
        <span>
          Signed in as <span className="font-medium text-stone-900">{email}</span>
        </span>
        <Button variant="quiet" onClick={signOut}>
          Sign out
        </Button>
      </div>
    </div>
  );
}
