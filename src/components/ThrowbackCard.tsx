"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import { companionReact } from "@/lib/companion/store";
import type { ThrowbackIdea } from "@/lib/throwback";
import type { Project } from "@/lib/types";
import { FORWARD } from "./PageMotion";
import { photoUrl } from "./ShootQueue";
import { buttonClass } from "./ui";

/**
 * Home's throwback card (lib/throwback.ts): on a slow week (nothing to
 * review, hardly anything approved lately), up to three past shoots worth
 * sharing again, each one tap from a new throwback shoot with its best
 * unposted photos. A past shoot that was never in the app can come in from
 * its client gallery on New shoot. On a busy week the card isn't shown.
 */
export function ThrowbackCard() {
  const router = useRouter();
  const [offer, setOffer] = useState<{ slow: boolean; ideas: ThrowbackIdea[] } | null>(null);
  const [making, setMaking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ slow: boolean; ideas: ThrowbackIdea[] }>("/api/throwbacks")
      .then(setOffer)
      .catch(() => setOffer(null));
  }, []);

  if (!offer?.slow) return null;

  async function make(idea: ThrowbackIdea) {
    if (making) return;
    setMaking(idea.projectId);
    setError(null);
    companionReact("think");
    try {
      const { project } = await api<{ project: Project }>("/api/throwbacks", jsonRequest("POST", { projectId: idea.projectId }));
      router.push(`/projects/${project.id}`, { transitionTypes: FORWARD });
    } catch (cause) {
      setError((cause as Error).message);
      setMaking(null);
    }
  }

  return (
    <section className="cc-card cc-appear min-[761px]:col-span-2" aria-labelledby="home-throwback">
      <h2 id="home-throwback">
        Slow week? Bring one back
        <Link href="/new?throwback=1" transitionTypes={FORWARD}>
          From an old gallery
        </Link>
      </h2>
      <p className="cc-hint m-0">
        {offer.ideas.length
          ? "A throwback keeps your feed going between shoots. I start with the photos you never posted."
          : "Nothing here is old enough yet. A shoot from before you used the app works too: start it from its client gallery."}
      </p>
      {offer.ideas.map((idea) => (
        <div key={idea.projectId} className="cc-hrow">
          {idea.photoId ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photoUrl(idea.projectId, idea.photoId)} alt="" decoding="async" />
          ) : (
            <span className="cc-hrow-blank" />
          )}
          <div>
            <b>{idea.name}</b>
            <small>
              {idea.why === idea.whenWords ? capital(idea.why) : `${capital(idea.whenWords)} · ${idea.why}`}
              {idea.hasGallery ? " · more in the client gallery" : ""}
            </small>
          </div>
          <button type="button" className={buttonClass("quiet")} disabled={!!making} aria-busy={making === idea.projectId} onClick={() => void make(idea)}>
            {making === idea.projectId ? "Making…" : "Make a throwback"}
          </button>
        </div>
      ))}
      {error && (
        <p role="alert" className="cc-rise m-0 mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
