"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { ProjectSummary } from "@/lib/types";
import { BACK } from "./PageMotion";

/**
 * Review opens the newest shoot with posts waiting to be checked. With
 * nothing waiting, it says so and points home.
 */
export function ReviewRedirect() {
  const router = useRouter();
  const [state, setState] = useState<"loading" | "none" | "error">("loading");
  useEffect(() => {
    api<{ projects: ProjectSummary[] }>("/api/projects")
      .then(({ projects }) => {
        const next = projects.find((p) => p.stage === "drafts");
        if (next) router.replace(`/projects/${next.id}`);
        else setState("none");
      })
      .catch(() => setState("error"));
  }, [router]);

  if (state === "loading") return <p className="text-stone-600">Finding what&apos;s waiting…</p>;
  if (state === "error") return <p className="text-stone-600">Couldn&apos;t load your shoots. Try again in a moment.</p>;
  return (
    <div className="cc-loaded">
      <h1 className="text-4xl font-bold text-stone-900 sm:text-5xl">All caught up</h1>
      <p className="mt-2 text-stone-600">No posts are waiting for you. New ones appear here when a shoot comes in from Lightroom or Resolve.</p>
      <Link href="/" transitionTypes={BACK} className="mt-6 inline-block font-medium text-violet-700 underline">
        Back to Home
      </Link>
    </div>
  );
}
