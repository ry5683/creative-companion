"use client";

import { useEffect, useState } from "react";
import { FIRST_SHOOT_HINTS, takeFirstShoot } from "@/lib/companion/firstShoot";
import { prefersReducedMotion } from "@/lib/companion/store";
import { setTips, showTip } from "@/lib/companion/tips";

const SOURCE = "first-shoot";

/**
 * On New shoot, right after the tour's "Make my first shoot": a hint from
 * him at each step of your first real shoot (lib/companion/firstShoot.ts).
 * The photos hint waits until photos are in; the others move on with
 * "Next tip". "No more tips" ends them. Leaving the page ends them too.
 */
export function FirstShootHints() {
  const [on, setOn] = useState(false);
  const [step, setStep] = useState(0);
  const [photos, setPhotos] = useState(false);

  // Read once the page is up (a timer, so a strict-mode double run doesn't use up the one-time key).
  useEffect(() => {
    const timer = setTimeout(() => {
      if (takeFirstShoot()) setOn(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  // The photos are in: the first hint is done.
  useEffect(() => {
    if (!on || photos) return;
    const timer = setInterval(() => {
      if (document.querySelector("[data-photo-key]")) setPhotos(true);
    }, 400);
    return () => clearInterval(timer);
  }, [on, photos]);

  useEffect(() => {
    if (!on) return;
    let index = step;
    while (index < FIRST_SHOOT_HINTS.length && FIRST_SHOOT_HINTS[index].waitsForPhotos && photos) index++;
    const hint = FIRST_SHOOT_HINTS[index];
    if (!hint) {
      setTips(SOURCE, []);
      return;
    }
    const el = document.querySelector(hint.at);
    el?.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    const phone = !window.matchMedia("(min-width: 761px)").matches;
    const last = index === FIRST_SHOOT_HINTS.length - 1;
    const timer = setTimeout(
      () =>
        showTip(
          SOURCE,
          {
            id: `${SOURCE}-${hint.id}`,
            title: hint.title,
            text: phone && hint.phoneText ? hint.phoneText : hint.text,
            at: hint.at,
            only: true,
            stay: true,
            actions: [
              { label: last ? "Got it" : "No more tips", quiet: !last, run: () => setOn(false) },
              ...(hint.waitsForPhotos || last ? [] : [{ label: "Next tip", primary: true, run: () => setStep(index + 1) }]),
            ],
          },
          `First shoot · ${index + 1} of ${FIRST_SHOOT_HINTS.length}`,
        ),
      // The page scrolls to the spot first, so he lands beside where it ends up.
      prefersReducedMotion() ? 0 : 450,
    );
    return () => clearTimeout(timer);
  }, [on, step, photos]);

  useEffect(() => {
    if (!on) setTips(SOURCE, []);
  }, [on]);
  useEffect(() => () => setTips(SOURCE, []), []);

  return null;
}
